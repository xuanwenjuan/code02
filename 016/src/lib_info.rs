use crate::compiler::CompilerInfo;
use crate::types::TypeNode;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SymbolInfo {
    pub name: String,
    pub demangled: Option<String>,
    pub kind: SymbolKind,
    pub visibility: SymbolVisibility,
    pub binding: SymbolBinding,
    pub section: Option<String>,
    pub size: u64,
    pub version: Option<String>,
    pub is_weak: bool,
    pub is_import: bool,
    pub type_signature: Option<TypeSignature>,
    pub parsed_type: Option<TypeNode>,
    pub params: Vec<TypeNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum SymbolKind {
    Function,
    Object,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum SymbolVisibility {
    Default,
    Hidden,
    Internal,
    Protected,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum SymbolBinding {
    Global,
    Local,
    Weak,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TypeSignature {
    pub return_type: Option<String>,
    pub param_types: Vec<String>,
    pub raw: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionInfo {
    pub version_name: String,
    pub parent_version: Option<String>,
    pub symbols: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibInfo {
    pub path: String,
    pub format: LibFormat,
    pub arch: Option<String>,
    pub exported_symbols: HashMap<String, SymbolInfo>,
    pub version_info: Vec<VersionInfo>,
    pub soname: Option<String>,
    pub needed_libs: Vec<String>,
    pub compiler_info: Option<CompilerInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum LibFormat {
    Elf,
    MachO,
    Pe,
    Unknown,
}

impl LibFormat {
    pub fn as_str(&self) -> &'static str {
        match self {
            LibFormat::Elf => "ELF",
            LibFormat::MachO => "Mach-O",
            LibFormat::Pe => "PE",
            LibFormat::Unknown => "Unknown",
        }
    }
}

impl SymbolInfo {
    pub fn display_name(&self) -> &str {
        self.demangled.as_deref().unwrap_or(&self.name)
    }
}
