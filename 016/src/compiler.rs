use goblin::elf::Elf;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};

static GCC_VERSIONS: Lazy<Vec<(u32, u32)>> = Lazy::new(|| vec![
    (4, 0),
    (5, 0),
    (6, 0),
    (7, 0),
    (8, 0),
    (9, 0),
    (11, 0),
    (12, 0),
    (13, 0),
]);

static CLANG_VERSIONS: Lazy<Vec<(u32, u32)>> = Lazy::new(|| vec![
    (3, 5),
    (4, 0),
    (5, 0),
    (6, 0),
    (7, 0),
    (8, 0),
    (9, 0),
    (10, 0),
    (11, 0),
    (12, 0),
    (13, 0),
    (14, 0),
    (15, 0),
    (16, 0),
    (17, 0),
]);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Compiler {
    GCC(u32, u32, u32),
    Clang(u32, u32, u32),
    MSVC(u32, u32),
    ICC(u32, u32),
    Unknown(String),
}

impl Compiler {
    pub fn name(&self) -> &str {
        match self {
            Compiler::GCC(_, _, _) => "GCC",
            Compiler::Clang(_, _, _) => "Clang",
            Compiler::MSVC(_, _) => "MSVC",
            Compiler::ICC(_, _) => "Intel ICC",
            Compiler::Unknown(s) => s,
        }
    }

    pub fn version_string(&self) -> String {
        match self {
            Compiler::GCC(major, minor, patch) => format!("{}.{}.{}", major, minor, patch),
            Compiler::Clang(major, minor, patch) => format!("{}.{}.{}", major, minor, patch),
            Compiler::MSVC(major, minor) => format!("{}.{}", major, minor),
            Compiler::ICC(major, minor) => format!("{}.{}", major, minor),
            Compiler::Unknown(_) => String::from("unknown"),
        }
    }
}

impl std::fmt::Display for Compiler {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} {}", self.name(), self.version_string())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompilerInfo {
    pub compiler: Compiler,
    pub cxx_standard: Option<String>,
    pub optimization_level: Option<String>,
    pub has_debug_info: bool,
    pub flags: Vec<String>,
}

pub fn detect_elf_compiler(elf: &Elf, bytes: &[u8]) -> CompilerInfo {
    let mut compiler = Compiler::Unknown("unknown".to_string());
    let mut flags = Vec::new();
    let mut has_debug_info = false;

    for sh in &elf.section_headers {
        if let Some(name) = elf.shdr_strtab.get_at(sh.sh_name) {
            if name.starts_with(".debug_") || name.starts_with(".zdebug_") {
                has_debug_info = true;
            }

            if name == ".comment" && sh.sh_type == goblin::elf::section_header::SHT_PROGBITS {
                if let Some(comment) = extract_section_content(bytes, sh) {
                    if let Some(c) = parse_comment_section(&comment) {
                        compiler = c;
                    }
                    flags.push(format!(".comment: {}", comment.trim()));
                }
            }

            if name == ".GCC.command.line" || name == ".gcc.command.line" {
                if let Some(cmdline) = extract_section_content(bytes, sh) {
                    flags.extend(parse_gcc_command_line(&cmdline));
                }
            }
        }
    }

    let cxx_standard = extract_cxx_standard(&flags);
    let optimization_level = extract_optimization_level(&flags);

    CompilerInfo {
        compiler,
        cxx_standard,
        optimization_level,
        has_debug_info,
        flags,
    }
}

fn extract_section_content(bytes: &[u8], sh: &goblin::elf::SectionHeader) -> Option<String> {
    let offset = sh.sh_offset as usize;
    let size = sh.sh_size as usize;
    if offset + size <= bytes.len() {
        let content = &bytes[offset..offset + size];
        String::from_utf8(content.iter().take_while(|&&b| b != 0).cloned().collect()).ok()
    } else {
        None
    }
}

fn parse_comment_section(comment: &str) -> Option<Compiler> {
    let lower = comment.to_lowercase();

    if lower.contains("clang version") || lower.contains("clang-") {
        return parse_clang_version(comment);
    }

    if lower.contains("gcc") || lower.contains("gnu c") {
        return parse_gcc_version(comment);
    }

    if lower.contains("intel") && (lower.contains("icc") || lower.contains("c++")) {
        return parse_icc_version(comment);
    }

    None
}

fn parse_gcc_version(s: &str) -> Option<Compiler> {
    if let Some(idx) = s.find("GCC:") {
        let rest = &s[idx + 4..];
        parse_version_triple(rest.trim_start_matches(|c: char| !c.is_ascii_digit()))
            .map(|(maj, min, pat)| Compiler::GCC(maj, min, pat))
    } else if let Some(idx) = s.find("GNU C") {
        let rest = &s[idx..];
        parse_version_triple_after_space(rest)
            .map(|(maj, min, pat)| Compiler::GCC(maj, min, pat))
    } else {
        None
    }
}

fn parse_clang_version(s: &str) -> Option<Compiler> {
    if let Some(idx) = s.find("clang version") {
        let rest = &s[idx + 13..].trim_start();
        parse_version_triple(rest).map(|(maj, min, pat)| Compiler::Clang(maj, min, pat))
    } else if let Some(idx) = s.find("clang-") {
        let rest = &s[idx + 6..];
        parse_version_triple(rest).map(|(maj, min, pat)| Compiler::Clang(maj, min, pat))
    } else {
        None
    }
}

fn parse_icc_version(s: &str) -> Option<Compiler> {
    if let Some(idx) = s.find("Intel") {
        let rest = &s[idx..];
        parse_version_pair_after_space(rest).map(|(maj, min)| Compiler::ICC(maj, min))
    } else {
        None
    }
}

fn parse_version_triple(s: &str) -> Option<(u32, u32, u32)> {
    let mut parts = s.split(|c: char| !c.is_ascii_digit() && c != '.');
    let first = parts.next()?;
    let mut nums = first.split('.');
    let major: u32 = nums.next()?.parse().ok()?;
    let minor: u32 = nums.next().unwrap_or("0").parse().unwrap_or(0);
    let patch: u32 = nums.next().unwrap_or("0").parse().unwrap_or(0);
    Some((major, minor, patch))
}

fn parse_version_triple_after_space(s: &str) -> Option<(u32, u32, u32)> {
    let start = s.find(|c: char| c.is_ascii_digit())?;
    parse_version_triple(&s[start..])
}

fn parse_version_pair_after_space(s: &str) -> Option<(u32, u32)> {
    let start = s.find(|c: char| c.is_ascii_digit())?;
    let rest = &s[start..];
    let mut parts = rest.split(|c: char| !c.is_ascii_digit() && c != '.');
    let first = parts.next()?;
    let mut nums = first.split('.');
    let major: u32 = nums.next()?.parse().ok()?;
    let minor: u32 = nums.next().unwrap_or("0").parse().unwrap_or(0);
    Some((major, minor))
}

fn parse_gcc_command_line(cmdline: &str) -> Vec<String> {
    cmdline
        .split_terminator('\0')
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect()
}

fn extract_cxx_standard(flags: &[String]) -> Option<String> {
    for flag in flags {
        if flag.starts_with("-std=c++") || flag.starts_with("-std=gnu++") {
            return Some(flag.clone());
        }
    }
    None
}

fn extract_optimization_level(flags: &[String]) -> Option<String> {
    for flag in flags {
        if flag == "-O0"
            || flag == "-O1"
            || flag == "-O2"
            || flag == "-O3"
            || flag == "-Os"
            || flag == "-Ofast"
            || flag == "-Og"
        {
            return Some(flag.clone());
        }
    }
    None
}

pub fn check_compiler_compatibility(old: &CompilerInfo, new: &CompilerInfo) -> CompatibilityResult {
    let mut issues = Vec::new();
    let mut warnings = Vec::new();

    match (&old.compiler, &new.compiler) {
        (Compiler::GCC(o1, o2, _), Compiler::GCC(n1, n2, _)) => {
            if o1 != n1 {
                issues.push(format!(
                    "GCC major version changed: {}.x -> {}.x",
                    o1, n1
                ));
            } else if o2 > n2 {
                warnings.push(format!(
                    "GCC minor version downgrade: {}.{} -> {}.{}",
                    o1, o2, n1, n2
                ));
            }
        }
        (Compiler::Clang(o1, _o2, _), Compiler::Clang(n1, _n2, _)) => {
            if o1 != n1 {
                warnings.push(format!(
                    "Clang major version changed: {}.x -> {}.x",
                    o1, n1
                ));
            }
        }
        (Compiler::MSVC(o1, o2), Compiler::MSVC(n1, n2)) => {
            if o1 != n1 {
                issues.push(format!(
                    "MSVC major version changed: {}.x -> {}.x",
                    o1, n1
                ));
            } else if o2 != n2 {
                warnings.push(format!(
                    "MSVC minor version changed: {}.{} -> {}.{}",
                    o1, o2, n1, n2
                ));
            }
        }
        (Compiler::GCC(_, _, _), Compiler::Clang(_, _, _))
        | (Compiler::Clang(_, _, _), Compiler::GCC(_, _, _)) => {
            warnings.push("Compiler changed: GCC <-> Clang".to_string());
        }
        (Compiler::Unknown(_), _) | (_, Compiler::Unknown(_)) => {
            warnings.push("Compiler information incomplete".to_string());
        }
        _ => {
            issues.push(format!(
                "Compiler changed: {} -> {}",
                old.compiler, new.compiler
            ));
        }
    }

    if old.cxx_standard != new.cxx_standard {
        warnings.push(format!(
            "C++ standard changed: {} -> {}",
            old.cxx_standard.as_deref().unwrap_or("unknown"),
            new.cxx_standard.as_deref().unwrap_or("unknown")
        ));
    }

    if old.optimization_level != new.optimization_level {
        warnings.push(format!(
            "Optimization level changed: {} -> {}",
            old.optimization_level.as_deref().unwrap_or("default"),
            new.optimization_level.as_deref().unwrap_or("default")
        ));
    }

    if old.has_debug_info != new.has_debug_info {
        warnings.push(format!(
            "Debug info presence changed: {} -> {}",
            old.has_debug_info, new.has_debug_info
        ));
    }

    let is_compatible = issues.is_empty();
    CompatibilityResult {
        issues,
        warnings,
        is_compatible,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompatibilityResult {
    pub issues: Vec<String>,
    pub warnings: Vec<String>,
    pub is_compatible: bool,
}

pub struct CompilerCompatibilityChecker;

impl CompilerCompatibilityChecker {
    pub fn new() -> Self {
        CompilerCompatibilityChecker
    }

    pub fn check_crosses_abi_boundary(&self, old: &Compiler, new: &Compiler) -> Vec<String> {
        let mut issues = Vec::new();

        match (old, new) {
            (Compiler::GCC(omaj, omin, _), Compiler::GCC(nmaj, nmin, _)) => {
                for &(maj, min) in GCC_VERSIONS.iter() {
                    if Self::is_between(*omaj, *omin, *nmaj, *nmin, maj, min) {
                        issues.push(format!(
                            "Crosses GCC ABI boundary at {}.{}",
                            maj, min
                        ));
                    }
                }
            }
            (Compiler::Clang(omaj, omin, _), Compiler::Clang(nmaj, nmin, _)) => {
                for &(maj, min) in CLANG_VERSIONS.iter() {
                    if Self::is_between(*omaj, *omin, *nmaj, *nmin, maj, min) {
                        issues.push(format!(
                            "Crosses Clang ABI boundary at {}.{}",
                            maj, min
                        ));
                    }
                }
            }
            _ => {}
        }

        issues
    }

    fn is_between(
        o_maj: u32,
        o_min: u32,
        n_maj: u32,
        n_min: u32,
        b_maj: u32,
        b_min: u32,
    ) -> bool {
        let old = (o_maj, o_min);
        let new = (n_maj, n_min);
        let boundary = (b_maj, b_min);

        if old < new {
            old < boundary && boundary <= new
        } else {
            new < boundary && boundary <= old
        }
    }
}
