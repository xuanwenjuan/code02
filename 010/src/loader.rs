use std::io::Read;
use std::path::Path;
use thiserror::Error;

#[derive(Error, Debug)]
pub enum LoadError {
    #[error("PCAP error: {0}")]
    Pcap(String),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("No packets found in pcap file")]
    EmptyPcap,
}

#[derive(Clone, Debug)]
pub struct Packet {
    pub index: usize,
    pub data: Vec<u8>,
    pub timestamp_us: Option<u64>,
}

#[derive(Clone, Debug)]
pub struct PacketStream {
    pub packets: Vec<Packet>,
    pub source: String,
}

const PCAP_MAGIC_BE: u32 = 0xa1b2c3d4;
const PCAP_MAGIC_LE: u32 = 0xd4c3b2a1;
const PCAPNG_MAGIC_BE: u32 = 0x0a0d0d0a;

impl PacketStream {
    pub fn from_raw_bytes(data: Vec<u8>, source: String) -> Self {
        let packet = Packet {
            index: 0,
            data,
            timestamp_us: None,
        };
        Self {
            packets: vec![packet],
            source,
        }
    }

    pub fn from_pcap(path: &Path) -> Result<Self, LoadError> {
        let source = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "unknown".to_string());

        let mut file = std::fs::File::open(path)?;
        let mut buf = Vec::new();
        file.read_to_end(&mut buf)?;

        if buf.len() < 4 {
            return Err(LoadError::Pcap("File too small".to_string()));
        }

        let magic = u32::from_be_bytes([buf[0], buf[1], buf[2], buf[3]]);

        if magic == PCAPNG_MAGIC_BE {
            return parse_pcapng(&buf, source);
        }

        if magic == PCAP_MAGIC_BE || magic == PCAP_MAGIC_LE {
            return parse_pcap(&buf, source);
        }

        Err(LoadError::Pcap(format!(
            "Unknown file format (magic: {:08x})",
            magic
        )))
    }

    pub fn combined_data(&self) -> Vec<u8> {
        self.packets
            .iter()
            .flat_map(|p| p.data.iter().copied())
            .collect()
    }

    pub fn first_packet_data(&self) -> &[u8] {
        &self.packets[0].data
    }
}

fn read_u32_be(data: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes([data[offset], data[offset + 1], data[offset + 2], data[offset + 3]])
}

fn read_u32_le(data: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([data[offset], data[offset + 1], data[offset + 2], data[offset + 3]])
}

fn read_u16_le(data: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([data[offset], data[offset + 1]])
}

fn read_u16_be(data: &[u8], offset: usize) -> u16 {
    u16::from_be_bytes([data[offset], data[offset + 1]])
}

fn parse_pcap(buf: &[u8], source: String) -> Result<PacketStream, LoadError> {
    if buf.len() < 24 {
        return Err(LoadError::Pcap("PCAP global header too short".to_string()));
    }

    let magic = read_u32_be(buf, 0);
    let le = magic == PCAP_MAGIC_LE;

    let read_u32: fn(&[u8], usize) -> u32 = if le { read_u32_le } else { read_u32_be };
    let read_u16: fn(&[u8], usize) -> u16 = if le { read_u16_le } else { read_u16_be };

    let _version_major = read_u16(buf, 4);
    let _version_minor = read_u16(buf, 6);
    let _thiszone = read_u32(buf, 8) as i32;
    let _sigfigs = read_u32(buf, 12);
    let _snaplen = read_u32(buf, 16);
    let network = read_u32(buf, 20);

    let link_header_size = link_layer_header_size(network);

    let mut offset = 24;
    let mut packets = Vec::new();
    let mut idx = 0;

    while offset + 16 <= buf.len() {
        let ts_sec = read_u32(buf, offset) as u64;
        let ts_usec = read_u32(buf, offset + 4) as u64;
        let incl_len = read_u32(buf, offset + 8) as usize;
        let _orig_len = read_u32(buf, offset + 12) as usize;

        offset += 16;

        if offset + incl_len > buf.len() {
            break;
        }

        let pkt_start = offset + link_header_size;
        let pkt_end = offset + incl_len;

        let data = if pkt_start < pkt_end && pkt_end <= buf.len() {
            buf[pkt_start..pkt_end].to_vec()
        } else if offset + incl_len <= buf.len() {
            buf[offset..offset + incl_len].to_vec()
        } else {
            break;
        };

        let timestamp_us = Some(ts_sec * 1_000_000 + ts_usec);

        packets.push(Packet {
            index: idx,
            data,
            timestamp_us,
        });

        idx += 1;
        offset += incl_len;
    }

    if packets.is_empty() {
        return Err(LoadError::EmptyPcap);
    }

    Ok(PacketStream { packets, source })
}

fn parse_pcapng(buf: &[u8], source: String) -> Result<PacketStream, LoadError> {
    let mut offset = 0;
    let mut packets = Vec::new();
    let mut idx = 0;
    let mut link_header_size = 14;

    while offset + 12 <= buf.len() {
        let block_type = read_u32_be(buf, offset);
        let block_len = read_u32_be(buf, offset + 4) as usize;

        if block_len < 12 || offset + block_len > buf.len() {
            break;
        }

        match block_type {
            0x0A0D0D0A => {
                if offset + 20 <= buf.len() {
                    let _byte_order = read_u32_be(buf, offset + 8);
                    let _major = read_u16_be(buf, offset + 12);
                    let _minor = read_u16_be(buf, offset + 14);
                    let _section_len = read_u32_be(buf, offset + 16);
                }
            }
            0x00000001 => {
                if offset + 24 <= buf.len() {
                    let link_type = read_u16_be(buf, offset + 20);
                    link_header_size = link_layer_header_size(link_type as u32);
                }
            }
            0x00000006 => {
                if offset + 28 <= buf.len() {
                    let ts_high = read_u32_be(buf, offset + 8) as u64;
                    let ts_low = read_u32_be(buf, offset + 12) as u64;
                    let _cap_len = read_u32_be(buf, offset + 16) as usize;
                    let _orig_len = read_u32_be(buf, offset + 20) as usize;
                    let pkt_start = offset + 28 + link_header_size;
                    let pkt_end_raw = offset + block_len - 4;
                    let timestamp_us = Some((ts_high << 32 | ts_low) / 1000);

                    let data = if pkt_start < pkt_end_raw && pkt_end_raw <= buf.len() {
                        buf[pkt_start..pkt_end_raw].to_vec()
                    } else if offset + 28 <= buf.len() {
                        buf[offset + 28..(offset + 28).min(buf.len())].to_vec()
                    } else {
                        Vec::new()
                    };

                    if !data.is_empty() {
                        packets.push(Packet {
                            index: idx,
                            data,
                            timestamp_us,
                        });
                        idx += 1;
                    }
                }
            }
            _ => {}
        }

        offset += block_len;
        if block_len == 0 {
            break;
        }
    }

    if packets.is_empty() {
        return Err(LoadError::EmptyPcap);
    }

    Ok(PacketStream { packets, source })
}

fn link_layer_header_size(link_type: u32) -> usize {
    match link_type {
        1 => 14,
        6 => 0,
        9 => 0,
        12 => 0,
        101 => 0,
        113 => 16,
        276 => 0,
        0 => 4,
        _ => 0,
    }
}
