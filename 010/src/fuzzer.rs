use crate::syntax_tree::{Endianness, ProtocolTree};

#[derive(Clone, Debug)]
pub enum MutationStrategy {
    BitFlip,
    ByteRandom,
    ByteBoundaryValues,
    IntegerOverflow,
    FieldTruncate,
    FieldExtend,
    FieldDuplicate,
    FieldRemove,
    MagicCorrupt,
    LengthFuzz,
    ChecksumInvalidate,
    PayloadSplice,
}

impl MutationStrategy {
    pub fn all() -> Vec<MutationStrategy> {
        vec![
            MutationStrategy::BitFlip,
            MutationStrategy::ByteRandom,
            MutationStrategy::ByteBoundaryValues,
            MutationStrategy::IntegerOverflow,
            MutationStrategy::FieldTruncate,
            MutationStrategy::FieldExtend,
            MutationStrategy::FieldDuplicate,
            MutationStrategy::FieldRemove,
            MutationStrategy::MagicCorrupt,
            MutationStrategy::LengthFuzz,
            MutationStrategy::ChecksumInvalidate,
            MutationStrategy::PayloadSplice,
        ]
    }

    pub fn name(&self) -> &str {
        match self {
            MutationStrategy::BitFlip => "bit_flip",
            MutationStrategy::ByteRandom => "byte_random",
            MutationStrategy::ByteBoundaryValues => "byte_boundary",
            MutationStrategy::IntegerOverflow => "int_overflow",
            MutationStrategy::FieldTruncate => "field_truncate",
            MutationStrategy::FieldExtend => "field_extend",
            MutationStrategy::FieldDuplicate => "field_duplicate",
            MutationStrategy::FieldRemove => "field_remove",
            MutationStrategy::MagicCorrupt => "magic_corrupt",
            MutationStrategy::LengthFuzz => "length_fuzz",
            MutationStrategy::ChecksumInvalidate => "checksum_inval",
            MutationStrategy::PayloadSplice => "payload_splice",
        }
    }
}

#[derive(Clone, Debug)]
pub struct MutatedPacket {
    pub data: Vec<u8>,
    pub strategy: String,
    pub field_index: usize,
    pub mutation_desc: String,
}

struct SimpleRng {
    state: u64,
}

impl SimpleRng {
    fn new(seed: u64) -> Self {
        Self { state: if seed == 0 { 1 } else { seed } }
    }

    fn next_u64(&mut self) -> u64 {
        self.state ^= self.state << 13;
        self.state ^= self.state >> 7;
        self.state ^= self.state << 17;
        self.state
    }

    fn next_usize(&mut self, max: usize) -> usize {
        (self.next_u64() as usize) % max
    }

    fn next_u8(&mut self) -> u8 {
        (self.next_u64() & 0xFF) as u8
    }

    fn next_bool(&mut self) -> bool {
        (self.next_u64() & 1) == 1
    }
}

pub struct Fuzzer {
    rng: SimpleRng,
    iteration: u64,
    strategies: Vec<MutationStrategy>,
}

impl Fuzzer {
    pub fn new(seed: u64) -> Self {
        Self {
            rng: SimpleRng::new(seed),
            iteration: 0,
            strategies: MutationStrategy::all(),
        }
    }

    pub fn with_strategies(seed: u64, strategies: Vec<MutationStrategy>) -> Self {
        Self {
            rng: SimpleRng::new(seed),
            iteration: 0,
            strategies,
        }
    }

    pub fn iteration(&self) -> u64 {
        self.iteration
    }

    pub fn generate_one(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let strategy_idx = self.rng.next_usize(self.strategies.len());
        let strategy = &self.strategies[strategy_idx];
        self.iteration += 1;

        match strategy {
            MutationStrategy::BitFlip => self.mutate_bit_flip(base, tree),
            MutationStrategy::ByteRandom => self.mutate_byte_random(base, tree),
            MutationStrategy::ByteBoundaryValues => self.mutate_byte_boundary(base, tree),
            MutationStrategy::IntegerOverflow => self.mutate_integer_overflow(base, tree),
            MutationStrategy::FieldTruncate => self.mutate_field_truncate(base, tree),
            MutationStrategy::FieldExtend => self.mutate_field_extend(base, tree),
            MutationStrategy::FieldDuplicate => self.mutate_field_duplicate(base, tree),
            MutationStrategy::FieldRemove => self.mutate_field_remove(base, tree),
            MutationStrategy::MagicCorrupt => self.mutate_magic_corrupt(base, tree),
            MutationStrategy::LengthFuzz => self.mutate_length_fuzz(base, tree),
            MutationStrategy::ChecksumInvalidate => self.mutate_checksum_invalidate(base, tree),
            MutationStrategy::PayloadSplice => self.mutate_payload_splice(base, tree),
        }
    }

    pub fn generate_batch(&mut self, base: &[u8], tree: &ProtocolTree, count: usize) -> Vec<MutatedPacket> {
        (0..count).map(|_| self.generate_one(base, tree)).collect()
    }

    fn pick_field(&mut self, tree: &ProtocolTree) -> usize {
        if tree.boundaries.is_empty() {
            0
        } else {
            self.rng.next_usize(tree.boundaries.len())
        }
    }

    fn mutate_bit_flip(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let mut data = base.to_vec();
        let field_idx = self.pick_field(tree);
        let desc;

        if !tree.boundaries.is_empty() && field_idx < tree.boundaries.len() {
            let b = &tree.boundaries[field_idx];
            if b.start < data.len() && b.end > b.start {
                let byte_offset = b.start + self.rng.next_usize(b.end - b.start);
                let bit_offset = self.rng.next_usize(8);
                if byte_offset < data.len() {
                    data[byte_offset] ^= 1 << bit_offset;
                }
                desc = format!("bit_flip @ byte {} bit {}", byte_offset, bit_offset);
            } else {
                let offset = self.rng.next_usize(data.len());
                data[offset] ^= 1 << self.rng.next_usize(8);
                desc = format!("bit_flip @ byte {} bit {}", offset, self.rng.next_usize(8));
            }
        } else if !data.is_empty() {
            let offset = self.rng.next_usize(data.len());
            let bit = self.rng.next_usize(8);
            data[offset] ^= 1 << bit;
            desc = format!("bit_flip @ byte {} bit {}", offset, bit);
        } else {
            desc = "bit_flip (empty)".to_string();
        }

        MutatedPacket {
            data,
            strategy: "bit_flip".to_string(),
            field_index: field_idx,
            mutation_desc: desc,
        }
    }

    fn mutate_byte_random(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let mut data = base.to_vec();
        let field_idx = self.pick_field(tree);
        let desc;

        if !tree.boundaries.is_empty() && field_idx < tree.boundaries.len() {
            let b = &tree.boundaries[field_idx];
            let count = (b.end - b.start).min(4).max(1);
            for _ in 0..count {
                let offset = b.start + self.rng.next_usize(b.end - b.start);
                if offset < data.len() {
                    data[offset] = self.rng.next_u8();
                }
            }
            desc = format!("byte_random in field {} ({} bytes)", field_idx, count);
        } else if !data.is_empty() {
            let count = self.rng.next_usize(4) + 1;
            for _ in 0..count {
                let offset = self.rng.next_usize(data.len());
                data[offset] = self.rng.next_u8();
            }
            desc = format!("byte_random ({} bytes)", count);
        } else {
            desc = "byte_random (empty)".to_string();
        }

        MutatedPacket {
            data,
            strategy: "byte_random".to_string(),
            field_index: field_idx,
            mutation_desc: desc,
        }
    }

    fn mutate_byte_boundary(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let mut data = base.to_vec();
        let field_idx = self.pick_field(tree);
        let boundary_values: &[u8] = &[0x00, 0x01, 0x7F, 0x80, 0xFE, 0xFF];
        let desc;

        if !tree.boundaries.is_empty() && field_idx < tree.boundaries.len() {
            let b = &tree.boundaries[field_idx];
            for i in b.start..b.end {
                if i < data.len() {
                    data[i] = boundary_values[self.rng.next_usize(boundary_values.len())];
                }
            }
            desc = format!("byte_boundary in field {}", field_idx);
        } else if !data.is_empty() {
            let offset = self.rng.next_usize(data.len());
            data[offset] = boundary_values[self.rng.next_usize(boundary_values.len())];
            desc = "byte_boundary (random offset)".to_string();
        } else {
            desc = "byte_boundary (empty)".to_string();
        }

        MutatedPacket {
            data,
            strategy: "byte_boundary".to_string(),
            field_index: field_idx,
            mutation_desc: desc,
        }
    }

    fn mutate_integer_overflow(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let mut data = base.to_vec();
        let desc;

        let int_fields: Vec<usize> = tree.boundaries.iter().enumerate()
            .filter(|(_, b)| {
                let ann = tree.annotations.get(&b.start);
                let ftype = ann.map(|a| a.field_type.as_str()).unwrap_or(&b.label);
                matches!(ftype, "length" | "type_id" | "sequence" | "flags")
                    && (b.end - b.start) <= 8
            })
            .map(|(i, _)| i)
            .collect();

        let field_idx = if int_fields.is_empty() {
            self.pick_field(tree)
        } else {
            int_fields[self.rng.next_usize(int_fields.len())]
        };

        if field_idx < tree.boundaries.len() {
            let b = &tree.boundaries[field_idx];
            let len = b.end - b.start;

            if b.start + len <= data.len() && len <= 8 {
                let overflow_vals: &[u64] = &[
                    0, 1,
                    u8::MAX as u64, (u8::MAX as u64) + 1,
                    u16::MAX as u64, (u16::MAX as u64) + 1,
                    u32::MAX as u64, (u32::MAX as u64) + 1,
                    u64::MAX,
                ];
                let val = overflow_vals[self.rng.next_usize(overflow_vals.len())];

                let ann = tree.annotations.get(&b.start);
                let is_le = ann.map(|a| matches!(a.endianness, Endianness::Little)).unwrap_or(false);

                for (byte_idx, i) in (b.start..b.start + len).enumerate() {
                    if i < data.len() {
                        let shift = if is_le { byte_idx * 8 } else { (len - 1 - byte_idx) * 8 };
                        data[i] = ((val >> shift) & 0xFF) as u8;
                    }
                }
                desc = format!("int_overflow field {} val={}", field_idx, val);
            } else {
                desc = "int_overflow (field too large)".to_string();
            }
        } else {
            desc = "int_overflow (no field)".to_string();
        }

        MutatedPacket {
            data,
            strategy: "int_overflow".to_string(),
            field_index: field_idx,
            mutation_desc: desc,
        }
    }

    fn mutate_field_truncate(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let field_idx = self.pick_field(tree);
        let desc;

        if field_idx < tree.boundaries.len() {
            let b = &tree.boundaries[field_idx];
            let field_len = b.end - b.start;
            let remove_count = if field_len > 1 {
                self.rng.next_usize(field_len - 1) + 1
            } else {
                1
            };
            let mut data = base.to_vec();
            let remove_start = b.end - remove_count;
            data.drain(remove_start..b.end);
            desc = format!("field_truncate field {} removed {} bytes from end", field_idx, remove_count);

            MutatedPacket {
                data,
                strategy: "field_truncate".to_string(),
                field_index: field_idx,
                mutation_desc: desc,
            }
        } else {
            let mut data = base.to_vec();
            if !data.is_empty() {
                let remove = self.rng.next_usize(data.len().min(4)) + 1;
                data.truncate(data.len().saturating_sub(remove));
            }
            MutatedPacket {
                data,
                strategy: "field_truncate".to_string(),
                field_index: field_idx,
                mutation_desc: "field_truncate (fallback)".to_string(),
            }
        }
    }

    fn mutate_field_extend(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let field_idx = self.pick_field(tree);
        let desc;

        if field_idx < tree.boundaries.len() {
            let b = &tree.boundaries[field_idx];
            let insert_count = self.rng.next_usize(16) + 1;
            let mut data = base.to_vec();
            let insert_data: Vec<u8> = (0..insert_count).map(|_| self.rng.next_u8()).collect();
            let insert_pos = b.end.min(data.len());
            data.splice(insert_pos..insert_pos, insert_data.iter().copied());
            desc = format!("field_extend field {} added {} bytes", field_idx, insert_count);

            MutatedPacket {
                data,
                strategy: "field_extend".to_string(),
                field_index: field_idx,
                mutation_desc: desc,
            }
        } else {
            let mut data = base.to_vec();
            let insert_count = self.rng.next_usize(8) + 1;
            let insert_data: Vec<u8> = (0..insert_count).map(|_| self.rng.next_u8()).collect();
            data.extend_from_slice(&insert_data);
            MutatedPacket {
                data,
                strategy: "field_extend".to_string(),
                field_index: field_idx,
                mutation_desc: "field_extend (fallback)".to_string(),
            }
        }
    }

    fn mutate_field_duplicate(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let field_idx = self.pick_field(tree);

        if field_idx < tree.boundaries.len() {
            let b = &tree.boundaries[field_idx];
            let mut data = base.to_vec();
            let field_data = base[b.start..b.end].to_vec();
            let insert_pos = b.end.min(data.len());
            data.splice(insert_pos..insert_pos, field_data.iter().copied());
            let desc = format!("field_duplicate field {} ({} bytes)", field_idx, b.end - b.start);

            MutatedPacket {
                data,
                strategy: "field_duplicate".to_string(),
                field_index: field_idx,
                mutation_desc: desc,
            }
        } else {
            MutatedPacket {
                data: base.to_vec(),
                strategy: "field_duplicate".to_string(),
                field_index: field_idx,
                mutation_desc: "field_duplicate (no field)".to_string(),
            }
        }
    }

    fn mutate_field_remove(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let field_idx = self.pick_field(tree);

        if field_idx < tree.boundaries.len() {
            let b = &tree.boundaries[field_idx];
            let mut data = base.to_vec();
            data.drain(b.start..b.end.min(data.len()));
            let desc = format!("field_remove field {} ({} bytes)", field_idx, b.end - b.start);

            MutatedPacket {
                data,
                strategy: "field_remove".to_string(),
                field_index: field_idx,
                mutation_desc: desc,
            }
        } else {
            MutatedPacket {
                data: base.to_vec(),
                strategy: "field_remove".to_string(),
                field_index: field_idx,
                mutation_desc: "field_remove (no field)".to_string(),
            }
        }
    }

    fn mutate_magic_corrupt(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let mut data = base.to_vec();
        let desc;

        let magic_fields: Vec<usize> = tree.boundaries.iter().enumerate()
            .filter(|(_, b)| {
                let ann = tree.annotations.get(&b.start);
                let ftype = ann.map(|a| a.field_type.as_str()).unwrap_or(&b.label);
                ftype == "magic"
            })
            .map(|(i, _)| i)
            .collect();

        if !magic_fields.is_empty() {
            let field_idx = magic_fields[self.rng.next_usize(magic_fields.len())];
            let b = &tree.boundaries[field_idx];
            for i in b.start..b.end {
                if i < data.len() {
                    data[i] = self.rng.next_u8();
                }
            }
            desc = format!("magic_corrupt field {}", field_idx);
        } else if !data.is_empty() {
            let count = self.rng.next_usize(4.min(data.len())) + 1;
            for i in 0..count {
                if i < data.len() {
                    data[i] = self.rng.next_u8();
                }
            }
            desc = "magic_corrupt (header prefix)".to_string();
        } else {
            desc = "magic_corrupt (empty)".to_string();
        }

        MutatedPacket {
            data,
            strategy: "magic_corrupt".to_string(),
            field_index: 0,
            mutation_desc: desc,
        }
    }

    fn mutate_length_fuzz(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let mut data = base.to_vec();
        let desc;

        let length_fields: Vec<usize> = tree.boundaries.iter().enumerate()
            .filter(|(_, b)| {
                let ann = tree.annotations.get(&b.start);
                let ftype = ann.map(|a| a.field_type.as_str()).unwrap_or(&b.label);
                ftype == "length" && (b.end - b.start) <= 4
            })
            .map(|(i, _)| i)
            .collect();

        if !length_fields.is_empty() {
            let field_idx = length_fields[self.rng.next_usize(length_fields.len())];
            let b = &tree.boundaries[field_idx];
            let len = b.end - b.start;

            let fuzz_values: &[u64] = &[
                0, 1,
                base.len() as u64,
                (base.len() as u64) + 1,
                (base.len() as u64) * 2,
                u8::MAX as u64,
                u16::MAX as u64,
                u32::MAX as u64,
                self.rng.next_u64(),
            ];
            let val = fuzz_values[self.rng.next_usize(fuzz_values.len())];

            if b.start + len <= data.len() {
                let ann = tree.annotations.get(&b.start);
                let is_le = ann.map(|a| matches!(a.endianness, Endianness::Little)).unwrap_or(false);
                for (byte_idx, i) in (b.start..b.start + len).enumerate() {
                    let shift = if is_le { byte_idx * 8 } else { (len - 1 - byte_idx) * 8 };
                    data[i] = ((val >> shift) & 0xFF) as u8;
                }
            }
            desc = format!("length_fuzz field {} val={}", field_idx, val);
        } else {
            desc = "length_fuzz (no length field)".to_string();
        }

        MutatedPacket {
            data,
            strategy: "length_fuzz".to_string(),
            field_index: 0,
            mutation_desc: desc,
        }
    }

    fn mutate_checksum_invalidate(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let mut data = base.to_vec();
        let desc;

        let cksum_fields: Vec<usize> = tree.boundaries.iter().enumerate()
            .filter(|(_, b)| {
                let ann = tree.annotations.get(&b.start);
                let ftype = ann.map(|a| a.field_type.as_str()).unwrap_or(&b.label);
                ftype == "checksum"
            })
            .map(|(i, _)| i)
            .collect();

        if !cksum_fields.is_empty() {
            let field_idx = cksum_fields[self.rng.next_usize(cksum_fields.len())];
            let b = &tree.boundaries[field_idx];
            for i in b.start..b.end {
                if i < data.len() {
                    data[i] ^= self.rng.next_u8();
                }
            }
            desc = format!("checksum_inval field {}", field_idx);
        } else if data.len() >= 2 {
            let offset = data.len() - 2;
            data[offset] ^= 0xFF;
            data[offset + 1] ^= 0xFF;
            desc = "checksum_inval (last 2 bytes)".to_string();
        } else {
            desc = "checksum_inval (too short)".to_string();
        }

        MutatedPacket {
            data,
            strategy: "checksum_inval".to_string(),
            field_index: 0,
            mutation_desc: desc,
        }
    }

    fn mutate_payload_splice(&mut self, base: &[u8], tree: &ProtocolTree) -> MutatedPacket {
        let mut data = base.to_vec();
        let desc;

        let payload_fields: Vec<usize> = tree.boundaries.iter().enumerate()
            .filter(|(_, b)| {
                let ann = tree.annotations.get(&b.start);
                let ftype = ann.map(|a| a.field_type.as_str()).unwrap_or(&b.label);
                ftype == "payload" || ftype == "data"
            })
            .map(|(i, _)| i)
            .collect();

        if !payload_fields.is_empty() {
            let field_idx = payload_fields[self.rng.next_usize(payload_fields.len())];
            let b = &tree.boundaries[field_idx];
            let field_len = b.end - b.start;

            if field_len > 0 && b.start < data.len() {
                let splice_start = b.start + self.rng.next_usize(field_len);
                let splice_len = self.rng.next_usize(field_len.min(32)) + 1;
                for i in 0..splice_len {
                    let pos = splice_start + i;
                    if pos < data.len() {
                        data[pos] = self.rng.next_u8();
                    }
                }
                desc = format!("payload_splice field {} @{} len={}", field_idx, splice_start, splice_len);
            } else {
                desc = "payload_splice (empty field)".to_string();
            }
        } else if !data.is_empty() {
            let start = self.rng.next_usize(data.len());
            let len = self.rng.next_usize(data.len().min(16)) + 1;
            for i in 0..len {
                let pos = start + i;
                if pos < data.len() {
                    data[pos] = self.rng.next_u8();
                }
            }
            desc = "payload_splice (random)".to_string();
        } else {
            desc = "payload_splice (empty)".to_string();
        }

        MutatedPacket {
            data,
            strategy: "payload_splice".to_string(),
            field_index: 0,
            mutation_desc: desc,
        }
    }
}
