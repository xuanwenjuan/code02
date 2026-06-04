use crate::types::{TypeNode, DemangledFunction};

pub fn demangle_msvc(name: &str) -> Option<DemangledFunction> {
    if !name.starts_with('?') {
        return None;
    }

    let s = &name[1..];
    let mut pos = 0;
    let chars: Vec<char> = s.chars().collect();

    if chars.len() == 0 {
        return None;
    }

    if chars[0] == '$' {
        return demangle_msvc_template(&chars, &mut pos);
    }

    let func_name = read_msvc_identifier(&chars, &mut pos);

    let mut scope = Vec::new();
    while pos < chars.len() && chars[pos] == '@' {
        pos += 1;
        if pos < chars.len() && chars[pos] != '@' && chars[pos] != 'Q' && chars[pos] != 'Y' {
            let ns = read_msvc_identifier(&chars, &mut pos);
            if !ns.is_empty() {
                scope.push(ns);
            }
        } else {
            break;
        }
    }
    scope.reverse();

    let mut is_const = false;
    let is_volatile = false;

    if pos < chars.len() && chars[pos] == 'Q' {
        is_const = true;
        pos += 1;
    }

    let calling_conv;
    if pos < chars.len() && chars[pos] == 'A' {
        calling_conv = Some("__cdecl".to_string());
        pos += 1;
    } else if pos < chars.len() && chars[pos] == 'I' {
        calling_conv = Some("__stdcall".to_string());
        pos += 1;
    } else if pos < chars.len() && chars[pos] == 'E' {
        calling_conv = Some("__thiscall".to_string());
        pos += 1;
    } else if pos < chars.len() && chars[pos] == 'G' {
        calling_conv = Some("__fastcall".to_string());
        pos += 1;
    } else {
        calling_conv = None;
    }

    let return_type = if pos < chars.len() {
        parse_msvc_type(&chars, &mut pos)
    } else {
        None
    };

    let mut params = Vec::new();
    while pos < chars.len() && chars[pos] != '@' && chars[pos] != 'Z' {
        if chars[pos] == 'X' {
            pos += 1;
            if params.is_empty() {
                break;
            }
        } else if let Some(ty) = parse_msvc_type(&chars, &mut pos) {
            params.push(ty);
        } else {
            break;
        }
    }

    Some(DemangledFunction {
        name: func_name,
        scope,
        return_type,
        params,
        is_const,
        is_volatile,
        is_static: false,
        is_virtual: false,
        calling_convention: calling_conv,
        template_args: Vec::new(),
    })
}

fn demangle_msvc_template(chars: &[char], pos: &mut usize) -> Option<DemangledFunction> {
    if *pos >= chars.len() {
        return None;
    }
    *pos += 1;

    let name = read_msvc_identifier(chars, pos);
    while *pos < chars.len() && chars[*pos] != '@' {
        *pos += 1;
    }
    if *pos < chars.len() {
        *pos += 1;
    }

    let mut scope = Vec::new();
    while *pos < chars.len() && chars[*pos] == '@' {
        *pos += 1;
        if *pos < chars.len() && chars[*pos] != '@' {
            let ns = read_msvc_identifier(chars, pos);
            if !ns.is_empty() {
                scope.push(ns);
            }
        } else {
            break;
        }
    }
    scope.reverse();

    Some(DemangledFunction {
        name,
        scope,
        return_type: None,
        params: Vec::new(),
        is_const: false,
        is_volatile: false,
        is_static: false,
        is_virtual: false,
        calling_convention: None,
        template_args: Vec::new(),
    })
}

fn read_msvc_identifier(chars: &[char], pos: &mut usize) -> String {
    let mut name = String::new();
    while *pos < chars.len() && chars[*pos] != '@' && chars[*pos] != '?' && chars[*pos] != '$' {
        name.push(chars[*pos]);
        *pos += 1;
    }
    name
}

fn parse_msvc_type(chars: &[char], pos: &mut usize) -> Option<TypeNode> {
    if *pos >= chars.len() {
        return None;
    }

    let c = chars[*pos];
    *pos += 1;

    match c {
        'X' => Some(TypeNode::Void),
        'C' => Some(TypeNode::SignedChar),
        'D' => Some(TypeNode::Char),
        'E' => Some(TypeNode::UnsignedChar),
        'F' => Some(TypeNode::Short),
        'G' => Some(TypeNode::UnsignedShort),
        'H' => Some(TypeNode::Int),
        'I' => Some(TypeNode::UnsignedInt),
        'J' => Some(TypeNode::Long),
        'K' => Some(TypeNode::UnsignedLong),
        'M' => Some(TypeNode::Float),
        'N' => Some(TypeNode::Double),
        'O' => Some(TypeNode::LongDouble),
        '_' => parse_msvc_extended_type(chars, pos),
        'P' => {
            let mut pointee = parse_msvc_type(chars, pos)?;
            if *pos < chars.len() && chars[*pos] == 'A' {
                *pos += 1;
            }
            if *pos < chars.len() && chars[*pos] == 'V' {
                pointee = TypeNode::Volatile(Box::new(pointee));
                *pos += 1;
            }
            Some(TypeNode::Pointer(Box::new(pointee)))
        }
        'Q' => {
            let mut pointee = parse_msvc_type(chars, pos)?;
            pointee = TypeNode::Const(Box::new(pointee));
            Some(TypeNode::Pointer(Box::new(pointee)))
        }
        'R' => {
            let pointee = parse_msvc_type(chars, pos)?;
            Some(TypeNode::LValueRef(Box::new(pointee)))
        }
        'S' => {
            let name = read_msvc_qualified_name(chars, pos);
            Some(TypeNode::Struct(name))
        }
        'T' => {
            let name = read_msvc_qualified_name(chars, pos);
            Some(TypeNode::Union(name))
        }
        'U' => {
            let name = read_msvc_qualified_name(chars, pos);
            Some(TypeNode::Class(name))
        }
        'V' => {
            let name = read_msvc_qualified_name(chars, pos);
            Some(TypeNode::Enum(name))
        }
        'W' => Some(TypeNode::WCharT),
        'Y' => {
            let return_type = parse_msvc_type(chars, pos)?;
            let mut params = Vec::new();
            while *pos < chars.len() && chars[*pos] != '@' && chars[*pos] != 'Z' {
                if chars[*pos] == 'X' {
                    *pos += 1;
                    break;
                }
                if let Some(ty) = parse_msvc_type(chars, pos) {
                    params.push(ty);
                } else {
                    break;
                }
            }
            Some(TypeNode::Function {
                return_type: Box::new(return_type),
                params,
                is_variadic: false,
            })
        }
        'Z' => {
            if *pos < chars.len() {
                parse_msvc_type(chars, pos).map(|t| TypeNode::Const(Box::new(t)))
            } else {
                None
            }
        }
        'A' => parse_msvc_type(chars, pos),
        'B' => {
            let inner = parse_msvc_type(chars, pos)?;
            Some(TypeNode::Volatile(Box::new(inner)))
        }
        _ => Some(TypeNode::Unknown(c.to_string())),
    }
}

fn parse_msvc_extended_type(chars: &[char], pos: &mut usize) -> Option<TypeNode> {
    if *pos >= chars.len() {
        return None;
    }
    let c = chars[*pos];
    *pos += 1;

    match c {
        'N' => Some(TypeNode::Bool),
        'L' => Some(TypeNode::LongLong),
        'M' => Some(TypeNode::UnsignedLongLong),
        'S' => Some(TypeNode::Char8T),
        'U' => Some(TypeNode::Char16T),
        'W' => Some(TypeNode::Char32T),
        'D' => Some(TypeNode::Int8),
        'E' => Some(TypeNode::UInt8),
        'F' => Some(TypeNode::Int16),
        'G' => Some(TypeNode::UInt16),
        'H' => Some(TypeNode::Int32),
        'I' => Some(TypeNode::UInt32),
        'J' => Some(TypeNode::Int64),
        'K' => Some(TypeNode::UInt64),
        _ => Some(TypeNode::Unknown(format!("_{}", c))),
    }
}

fn read_msvc_qualified_name(chars: &[char], pos: &mut usize) -> String {
    let mut parts = Vec::new();
    loop {
        if *pos >= chars.len() {
            break;
        }
        if chars[*pos] == '@' {
            *pos += 1;
            break;
        }
        let part = read_msvc_identifier(chars, pos);
        if part.is_empty() {
            break;
        }
        parts.push(part);
        if *pos < chars.len() && chars[*pos] == '@' {
            *pos += 1;
        }
    }
    parts.reverse();
    parts.join("::")
}

pub fn type_signature_from_msvc(name: &str) -> Option<(TypeNode, Vec<TypeNode>)> {
    let demangled = demangle_msvc(name)?;
    let ret = demangled.return_type?;
    Some((ret, demangled.params))
}
