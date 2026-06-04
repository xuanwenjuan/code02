use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum TypeNode {
    Void,
    Bool,
    Char,
    SignedChar,
    UnsignedChar,
    Short,
    UnsignedShort,
    Int,
    UnsignedInt,
    Long,
    UnsignedLong,
    LongLong,
    UnsignedLongLong,
    Float,
    Double,
    LongDouble,
    WCharT,
    Char8T,
    Char16T,
    Char32T,
    Int8,
    UInt8,
    Int16,
    UInt16,
    Int32,
    UInt32,
    Int64,
    UInt64,
    Int128,
    UInt128,
    NullptrT,
    Pointer(Box<TypeNode>),
    LValueRef(Box<TypeNode>),
    RValueRef(Box<TypeNode>),
    Const(Box<TypeNode>),
    Volatile(Box<TypeNode>),
    Restrict(Box<TypeNode>),
    Array(Box<TypeNode>, Option<u64>),
    Function {
        return_type: Box<TypeNode>,
        params: Vec<TypeNode>,
        is_variadic: bool,
    },
    Struct(String),
    Class(String),
    Union(String),
    Enum(String),
    Typedef(String),
    Template {
        base: String,
        args: Vec<TypeNode>,
    },
    Qualified {
        scope: Vec<String>,
        name: String,
    },
    MemberPointer {
        class: String,
        pointee: Box<TypeNode>,
    },
    Unknown(String),
}

impl fmt::Display for TypeNode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TypeNode::Void => write!(f, "void"),
            TypeNode::Bool => write!(f, "bool"),
            TypeNode::Char => write!(f, "char"),
            TypeNode::SignedChar => write!(f, "signed char"),
            TypeNode::UnsignedChar => write!(f, "unsigned char"),
            TypeNode::Short => write!(f, "short"),
            TypeNode::UnsignedShort => write!(f, "unsigned short"),
            TypeNode::Int => write!(f, "int"),
            TypeNode::UnsignedInt => write!(f, "unsigned int"),
            TypeNode::Long => write!(f, "long"),
            TypeNode::UnsignedLong => write!(f, "unsigned long"),
            TypeNode::LongLong => write!(f, "long long"),
            TypeNode::UnsignedLongLong => write!(f, "unsigned long long"),
            TypeNode::Float => write!(f, "float"),
            TypeNode::Double => write!(f, "double"),
            TypeNode::LongDouble => write!(f, "long double"),
            TypeNode::WCharT => write!(f, "wchar_t"),
            TypeNode::Char8T => write!(f, "char8_t"),
            TypeNode::Char16T => write!(f, "char16_t"),
            TypeNode::Char32T => write!(f, "char32_t"),
            TypeNode::Int8 => write!(f, "int8_t"),
            TypeNode::UInt8 => write!(f, "uint8_t"),
            TypeNode::Int16 => write!(f, "int16_t"),
            TypeNode::UInt16 => write!(f, "uint16_t"),
            TypeNode::Int32 => write!(f, "int32_t"),
            TypeNode::UInt32 => write!(f, "uint32_t"),
            TypeNode::Int64 => write!(f, "int64_t"),
            TypeNode::UInt64 => write!(f, "uint64_t"),
            TypeNode::Int128 => write!(f, "__int128"),
            TypeNode::UInt128 => write!(f, "unsigned __int128"),
            TypeNode::NullptrT => write!(f, "std::nullptr_t"),
            TypeNode::Pointer(inner) => write!(f, "{}*", inner),
            TypeNode::LValueRef(inner) => write!(f, "{}&", inner),
            TypeNode::RValueRef(inner) => write!(f, "{}&&", inner),
            TypeNode::Const(inner) => write!(f, "{} const", inner),
            TypeNode::Volatile(inner) => write!(f, "{} volatile", inner),
            TypeNode::Restrict(inner) => write!(f, "{} restrict", inner),
            TypeNode::Array(inner, Some(len)) => write!(f, "{}[{}]", inner, len),
            TypeNode::Array(inner, None) => write!(f, "{}[]", inner),
            TypeNode::Function { return_type, params, is_variadic } => {
                let params_str: Vec<String> = params.iter().map(|p| p.to_string()).collect();
                let variadic = if *is_variadic && !params.is_empty() { ", ..." } else { "" };
                write!(f, "{}({}{})", return_type, params_str.join(", "), variadic)
            }
            TypeNode::Struct(name) => write!(f, "struct {}", name),
            TypeNode::Class(name) => write!(f, "class {}", name),
            TypeNode::Union(name) => write!(f, "union {}", name),
            TypeNode::Enum(name) => write!(f, "enum {}", name),
            TypeNode::Typedef(name) => write!(f, "{}", name),
            TypeNode::Template { base, args } => {
                let args_str: Vec<String> = args.iter().map(|a| a.to_string()).collect();
                write!(f, "{}<{}>", base, args_str.join(", "))
            }
            TypeNode::Qualified { scope, name } => {
                let scope_str = scope.join("::");
                if scope_str.is_empty() {
                    write!(f, "{}", name)
                } else {
                    write!(f, "{}::{}", scope_str, name)
                }
            }
            TypeNode::MemberPointer { class, pointee } => {
                write!(f, "{}::*{}", class, pointee)
            }
            TypeNode::Unknown(s) => write!(f, "{}", s),
        }
    }
}

#[derive(Debug, Clone)]
pub struct DemangledFunction {
    pub name: String,
    pub scope: Vec<String>,
    pub return_type: Option<TypeNode>,
    pub params: Vec<TypeNode>,
    pub is_const: bool,
    pub is_volatile: bool,
    pub is_static: bool,
    pub is_virtual: bool,
    pub calling_convention: Option<String>,
    pub template_args: Vec<TypeNode>,
}

impl fmt::Display for DemangledFunction {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let scope = if self.scope.is_empty() {
            String::new()
        } else {
            format!("{}::", self.scope.join("::"))
        };

        let template = if self.template_args.is_empty() {
            String::new()
        } else {
            let args: Vec<String> = self.template_args.iter().map(|a| a.to_string()).collect();
            format!("<{}>", args.join(", "))
        };

        let params: Vec<String> = self.params.iter().map(|p| p.to_string()).collect();

        let cv = match (self.is_const, self.is_volatile) {
            (true, true) => " const volatile",
            (true, false) => " const",
            (false, true) => " volatile",
            (false, false) => "",
        };

        if let Some(ref ret) = self.return_type {
            write!(f, "{} {}{}{}({}){}", ret, scope, self.name, template, params.join(", "), cv)
        } else {
            write!(f, "{}{}{}({}){}", scope, self.name, template, params.join(", "), cv)
        }
    }
}
