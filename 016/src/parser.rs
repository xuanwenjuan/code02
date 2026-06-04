use goblin::{elf::Elf, mach::Mach, pe::PE};
use std::collections::HashMap;
use std::path::Path;

use crate::lib_info::*;
use crate::msvc_demangle;
use crate::itanium_demangle;
use crate::compiler;
use crate::types::TypeNode;

pub fn parse_library(path: &Path) -> Result<LibInfo, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("Failed to read file {}: {}", path.display(), e))?;

    if bytes.len() < 4 {
        return Err(format!("File too small: {}", path.display()));
    }

    let magic = &bytes[..4];
    if magic.starts_with(&[0x7f, b'E', b'L', b'F']) {
        parse_elf(&bytes, path)
    } else if magic.starts_with(&[0xfe, 0xed, 0xfa, 0xce])
        || magic.starts_with(&[0xce, 0xfa, 0xed, 0xfe])
        || magic.starts_with(&[0xfe, 0xed, 0xfa, 0xcf])
        || magic.starts_with(&[0xcf, 0xfa, 0xed, 0xfe])
    {
        parse_macho(&bytes, path)
    } else if magic.starts_with(&[0x4d, 0x5a]) {
        parse_pe(&bytes, path)
    } else {
        Err(format!(
            "Unknown file format for: {}. Expected ELF, Mach-O, or PE.",
            path.display()
        ))
    }
}

fn parse_elf(bytes: &[u8], path: &Path) -> Result<LibInfo, String> {
    let elf = Elf::parse(bytes)
        .map_err(|e| format!("Failed to parse ELF file {}: {}", path.display(), e))?;

    let arch = format_elf_arch(&elf.header);
    let mut exported_symbols = HashMap::new();
    let version_map = build_elf_version_map(&elf);
    let compiler_info = compiler::detect_elf_compiler(&elf, bytes);

    for sym in elf.dynsyms.iter() {
        if sym.is_import() {
            continue;
        }

        if sym.st_shndx == goblin::elf::section_header::SHN_UNDEF as usize {
            continue;
        }

        if sym.st_shndx == goblin::elf::section_header::SHN_ABS as usize
            || sym.st_shndx == goblin::elf::section_header::SHN_COMMON as usize
        {
            continue;
        }

        if sym.st_bind() == goblin::elf::sym::STB_LOCAL {
            continue;
        }

        let stype = sym.st_type();
        if stype == goblin::elf::sym::STT_SECTION
            || stype == goblin::elf::sym::STT_FILE
            || stype == goblin::elf::sym::STT_NOTYPE
        {
            continue;
        }

        let svis = sym.st_visibility();
        if svis == goblin::elf::sym::STV_HIDDEN || svis == goblin::elf::sym::STV_INTERNAL {
            continue;
        }

        let name = match elf.dynstrtab.get_at(sym.st_name) {
            Some(n) if !n.is_empty() => n.to_string(),
            _ => continue,
        };

        if name.starts_with('$')
            || name.starts_with(".hidden")
            || name.starts_with(".LC")
            || name.starts_with("__gnu_lto_")
        {
            continue;
        }

        let kind = match sym.st_type() {
            goblin::elf::sym::STT_FUNC => SymbolKind::Function,
            goblin::elf::sym::STT_OBJECT => SymbolKind::Object,
            _ => SymbolKind::Unknown,
        };

        let visibility = match sym.st_visibility() {
            goblin::elf::sym::STV_DEFAULT => SymbolVisibility::Default,
            goblin::elf::sym::STV_HIDDEN => SymbolVisibility::Hidden,
            goblin::elf::sym::STV_INTERNAL => SymbolVisibility::Internal,
            goblin::elf::sym::STV_PROTECTED => SymbolVisibility::Protected,
            _ => SymbolVisibility::Unknown,
        };

        let binding = match sym.st_bind() {
            goblin::elf::sym::STB_GLOBAL => SymbolBinding::Global,
            goblin::elf::sym::STB_LOCAL => SymbolBinding::Local,
            goblin::elf::sym::STB_WEAK => SymbolBinding::Weak,
            _ => SymbolBinding::Unknown,
        };

        let is_weak = binding == SymbolBinding::Weak;

        let section = elf
            .section_headers
            .get(sym.st_shndx as usize)
            .and_then(|s| elf.shdr_strtab.get_at(s.sh_name).map(|n| n.to_string()));

        let version = version_map.get(&sym.st_name).cloned();
        let (demangled, parsed_type, params) = demangle_symbol_with_types(&name, kind.clone());
        let type_signature = build_type_signature(&demangled, &parsed_type, &params);

        exported_symbols.insert(
            name.clone(),
            SymbolInfo {
                name,
                demangled,
                kind,
                visibility,
                binding,
                section,
                size: sym.st_size,
                version,
                is_weak,
                is_import: false,
                type_signature,
                parsed_type,
                params,
            },
        );
    }

    let version_info = extract_elf_version_info(&elf);
    let soname = elf.soname.map(|s| s.to_string());
    let needed_libs = elf.libraries.iter().map(|s| s.to_string()).collect();

    Ok(LibInfo {
        path: path.display().to_string(),
        format: LibFormat::Elf,
        arch: Some(arch),
        exported_symbols,
        version_info,
        soname,
        needed_libs,
        compiler_info: Some(compiler_info),
    })
}

fn build_elf_version_map(elf: &Elf) -> HashMap<usize, String> {
    let mut map = HashMap::new();

    let versym_section = match &elf.versym {
        Some(vs) => vs,
        None => return map,
    };

    let verdef_section = match &elf.verdef {
        Some(vd) => vd,
        None => return map,
    };

    let verdef_names: HashMap<u16, String> = verdef_section
        .iter()
        .filter_map(|vd| {
            let aux = vd.iter().next()?;
            let name = elf.dynstrtab.get_at(aux.vda_name)?;
            Some((vd.vd_ndx, name.to_string()))
        })
        .collect();

    for (idx, ver) in versym_section.iter().enumerate() {
        let ver_idx = ver.version();
        if ver_idx <= 1 {
            continue;
        }

        if let Some(name) = verdef_names.get(&ver_idx) {
            if let Some(sym) = elf.dynsyms.get(idx) {
                map.insert(sym.st_name, name.clone());
            }
        }
    }

    map
}

fn extract_elf_version_info(elf: &Elf) -> Vec<VersionInfo> {
    let mut versions = Vec::new();

    let verdef_section = match &elf.verdef {
        Some(vd) => vd,
        None => return versions,
    };

    for vd in verdef_section.iter() {
        let mut aux_iter = vd.iter();
        let version_name = aux_iter
            .next()
            .and_then(|aux| elf.dynstrtab.get_at(aux.vda_name).map(|n| n.to_string()));

        if let Some(name) = version_name {
            let parent_version = if vd.vd_cnt > 1 {
                aux_iter
                    .next()
                    .and_then(|aux| elf.dynstrtab.get_at(aux.vda_name).map(|n| n.to_string()))
            } else {
                None
            };

            versions.push(VersionInfo {
                version_name: name,
                parent_version,
                symbols: Vec::new(),
            });
        }
    }

    versions
}

fn parse_macho(bytes: &[u8], path: &Path) -> Result<LibInfo, String> {
    let mach = Mach::parse(bytes)
        .map_err(|e| format!("Failed to parse Mach-O file {}: {}", path.display(), e))?;

    let mut exported_symbols = HashMap::new();
    let mut arch = String::from("Unknown");

    match mach {
        Mach::Fat(fat) => {
            for arch_result in fat.iter_arches() {
                if let Ok(arch_obj) = arch_result {
                    arch = format_macho_arch(arch_obj.cputype());
                    let slice = arch_obj.slice(bytes);
                    if let Ok(macho) = goblin::mach::MachO::parse(slice, 0) {
                        extract_macho_symbols(&macho, &mut exported_symbols);
                    }
                }
            }
        }
        Mach::Binary(macho) => {
            arch = format_macho_arch(macho.header.cputype());
            extract_macho_symbols(&macho, &mut exported_symbols);
        }
    }

    Ok(LibInfo {
        path: path.display().to_string(),
        format: LibFormat::MachO,
        arch: Some(arch),
        exported_symbols,
        version_info: Vec::new(),
        soname: None,
        needed_libs: Vec::new(),
        compiler_info: None,
    })
}

fn extract_macho_symbols(
    macho: &goblin::mach::MachO,
    exported_symbols: &mut HashMap<String, SymbolInfo>,
) {
    if let Some(symbols) = macho.symbols.as_ref() {
        for sym_result in symbols.iter() {
            let (name, nlist) = match sym_result {
                Ok(pair) => pair,
                Err(_) => continue,
            };

            if nlist.is_undefined() || !nlist.is_global() {
                continue;
            }

            if nlist.is_stab() {
                continue;
            }

            if nlist.get_type() == goblin::mach::symbols::N_INDR {
                continue;
            }

            if nlist.n_type & goblin::mach::symbols::N_PEXT != 0 {
                continue;
            }

            let name_str = if name.starts_with('_') {
                &name[1..]
            } else {
                name
            };

            if name_str.is_empty() {
                continue;
            }

            let kind = if name.starts_with('_') {
                SymbolKind::Function
            } else {
                SymbolKind::Object
            };

            let (demangled, parsed_type, params) = demangle_symbol_with_types(name, kind.clone());
            let type_signature = build_type_signature(&demangled, &parsed_type, &params);

            exported_symbols.insert(
                name.to_string(),
                SymbolInfo {
                    name: name.to_string(),
                    demangled,
                    kind,
                    visibility: SymbolVisibility::Default,
                    binding: if nlist.is_weak() {
                        SymbolBinding::Weak
                    } else {
                        SymbolBinding::Global
                    },
                    section: None,
                    size: 0,
                    version: None,
                    is_weak: nlist.is_weak(),
                    is_import: false,
                    type_signature,
                    parsed_type,
                    params,
                },
            );
        }
    }
}

fn parse_pe(bytes: &[u8], path: &Path) -> Result<LibInfo, String> {
    let pe = PE::parse(bytes)
        .map_err(|e| format!("Failed to parse PE file {}: {}", path.display(), e))?;

    let arch = match pe.header.coff_header.machine {
        goblin::pe::header::COFF_MACHINE_X86_64 => "x86_64",
        goblin::pe::header::COFF_MACHINE_X86 => "x86",
        goblin::pe::header::COFF_MACHINE_ARM64 => "ARM64",
        _ => "Unknown",
    }
    .to_string();

    let mut exported_symbols = HashMap::new();

    for exp in pe.exports.iter() {
        let name = match exp.name {
            Some(n) if !n.is_empty() => n.to_string(),
            _ => continue,
        };

        if name.starts_with("__imp_") {
            continue;
        }

        let (demangled, parsed_type, params) = demangle_msvc_with_types(&name);
        let kind = if demangled.is_some() && parsed_type.is_some() {
            SymbolKind::Function
        } else {
            SymbolKind::Unknown
        };
        let type_signature = build_type_signature(&demangled, &parsed_type, &params);

        exported_symbols.insert(
            name.clone(),
            SymbolInfo {
                name,
                demangled,
                kind,
                visibility: SymbolVisibility::Default,
                binding: SymbolBinding::Global,
                section: None,
                size: 0,
                version: exp.reexport.as_ref().map(|r| format!("{:?}", r)),
                is_weak: false,
                is_import: false,
                type_signature,
                parsed_type,
                params,
            },
        );
    }

    Ok(LibInfo {
        path: path.display().to_string(),
        format: LibFormat::Pe,
        arch: Some(arch),
        exported_symbols,
        version_info: Vec::new(),
        soname: None,
        needed_libs: Vec::new(),
        compiler_info: None,
    })
}

fn demangle_symbol_with_types(name: &str, _kind: SymbolKind) -> (Option<String>, Option<TypeNode>, Vec<TypeNode>) {
    let rustc_demangled = rustc_demangle::try_demangle(name)
        .ok()
        .map(|d| format!("{:#}", d));

    let itanium_parsed = if name.starts_with("_Z") || name.starts_with("__Z") {
        itanium_demangle::parse_itanium_type(name)
    } else {
        None
    };

    match (rustc_demangled, itanium_parsed) {
        (Some(demangled), Some(TypeNode::Function { return_type, params, .. })) => {
            let params_from_demangle = itanium_demangle::extract_function_params_from_demangled(&demangled);
            if !params_from_demangle.is_empty() {
                (Some(demangled), Some(*return_type), params_from_demangle)
            } else {
                (Some(demangled), Some(*return_type), params)
            }
        }
        (Some(demangled), Some(other)) => {
            let params = itanium_demangle::extract_function_params_from_demangled(&demangled);
            (Some(demangled), Some(other), params)
        }
        (Some(demangled), None) => {
            let params = itanium_demangle::extract_function_params_from_demangled(&demangled);
            (Some(demangled), None, params)
        }
        (None, Some(TypeNode::Function { return_type, params, .. })) => {
            (None, Some(*return_type), params)
        }
        (None, Some(other)) => {
            (None, Some(other), Vec::new())
        }
        (None, None) => {
            (None, None, Vec::new())
        }
    }
}

fn demangle_msvc_with_types(name: &str) -> (Option<String>, Option<TypeNode>, Vec<TypeNode>) {
    match msvc_demangle::demangle_msvc(name) {
        Some(demangled) => {
            let demangled_str = demangled.to_string();
            let ret_type = demangled.return_type.clone();
            let params = demangled.params.clone();
            (Some(demangled_str), ret_type, params)
        }
        None => (None, None, Vec::new()),
    }
}

fn build_type_signature(
    demangled: &Option<String>,
    parsed_type: &Option<TypeNode>,
    params: &[TypeNode],
) -> Option<TypeSignature> {
    let return_type = match parsed_type {
        Some(ty) => Some(ty.to_string()),
        None => {
            if let Some(dem) = demangled {
                extract_return_type_from_demangled(dem)
            } else {
                None
            }
        }
    };

    let param_types: Vec<String> = if !params.is_empty() {
        params.iter().map(|p| p.to_string()).collect()
    } else if let Some(dem) = demangled {
        extract_params_from_demangled(dem)
    } else {
        Vec::new()
    };

    if return_type.is_none() && param_types.is_empty() {
        None
    } else {
        Some(TypeSignature {
            return_type,
            param_types,
            raw: demangled.clone(),
        })
    }
}

fn extract_return_type_from_demangled(demangled: &str) -> Option<String> {
    let paren_start = demangled.find('(')?;
    let before_paren = &demangled[..paren_start];
    let ret_type = before_paren
        .rsplit(|c: char| c == ' ' || c == ':')
        .nth(0)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    ret_type
}

fn extract_params_from_demangled(demangled: &str) -> Vec<String> {
    let paren_start = match demangled.find('(') {
        Some(p) => p,
        None => return Vec::new(),
    };

    let paren_end = match demangled[paren_start..].find(')') {
        Some(p) => paren_start + p,
        None => return Vec::new(),
    };

    let params_str = &demangled[paren_start + 1..paren_end];
    if params_str.trim().is_empty() || params_str.trim() == "void" {
        return Vec::new();
    }

    let mut params = Vec::new();
    let mut depth = 0;
    let mut current = String::new();

    for ch in params_str.chars() {
        match ch {
            '<' | '(' | '[' => {
                depth += 1;
                current.push(ch);
            }
            '>' | ')' | ']' => {
                depth -= 1;
                current.push(ch);
            }
            ',' if depth == 0 => {
                params.push(current.trim().to_string());
                current.clear();
            }
            _ => {
                current.push(ch);
            }
        }
    }

    if !current.trim().is_empty() {
        params.push(current.trim().to_string());
    }

    params
}

fn format_elf_arch(header: &goblin::elf::Header) -> String {
    match header.e_machine {
        goblin::elf::header::EM_X86_64 => "x86_64",
        goblin::elf::header::EM_386 => "x86",
        goblin::elf::header::EM_AARCH64 => "ARM64",
        goblin::elf::header::EM_ARM => "ARM",
        goblin::elf::header::EM_RISCV => "RISC-V",
        goblin::elf::header::EM_PPC64 => "PPC64",
        goblin::elf::header::EM_PPC => "PPC",
        goblin::elf::header::EM_S390 => "S390X",
        goblin::elf::header::EM_MIPS => "MIPS",
        _ => "Unknown",
    }
    .to_string()
}

fn format_macho_arch(cputype: u32) -> String {
    match cputype {
        goblin::mach::constants::cputype::CPU_TYPE_X86_64 => "x86_64",
        goblin::mach::constants::cputype::CPU_TYPE_ARM64 => "ARM64",
        goblin::mach::constants::cputype::CPU_TYPE_X86 => "x86",
        _ => "Unknown",
    }
    .to_string()
}
