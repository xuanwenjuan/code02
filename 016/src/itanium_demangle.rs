use crate::types::TypeNode;

pub fn parse_itanium_type(mangled: &str) -> Option<TypeNode> {
    if !mangled.starts_with("_Z") && !mangled.starts_with("__Z") {
        return None;
    }

    let s = if mangled.starts_with("__Z") {
        &mangled[3..]
    } else {
        &mangled[2..]
    };

    let chars: Vec<char> = s.chars().collect();
    let mut pos = 0;

    parse_itanium_function_type(&chars, &mut pos)
}

fn parse_itanium_function_type(chars: &[char], pos: &mut usize) -> Option<TypeNode> {
    skip_cv_qualifiers(chars, pos);

    if *pos >= chars.len() {
        return None;
    }

    if chars[*pos] == 'N' {
        *pos += 1;
        let _name = parse_nested_name(chars, pos);
    } else {
        parse_name(chars, pos);
    }

    if *pos < chars.len() && chars[*pos] == 'I' {
        parse_template_args(chars, pos);
    }

    let mut params = Vec::new();
    if *pos < chars.len() && chars[*pos] == 'E' {
        *pos += 1;
    }

    while *pos < chars.len() && chars[*pos] != 'v' && chars[*pos] != 'E' && chars[*pos] != 'i' {
        if let Some(ty) = parse_builtin_type(chars, pos) {
            params.push(ty);
        } else {
            break;
        }
    }

    if *pos < chars.len() && chars[*pos] == 'v' {
        *pos += 1;
        if params.is_empty() {
        }
    }

    if *pos < chars.len() && chars[*pos] == 'E' {
        *pos += 1;
    }

    Some(TypeNode::Function {
        return_type: Box::new(TypeNode::Unknown("auto".to_string())),
        params,
        is_variadic: false,
    })
}

fn skip_cv_qualifiers(chars: &[char], pos: &mut usize) {
    while *pos < chars.len() {
        match chars[*pos] {
            'K' | 'V' | 'r' | 'R' => *pos += 1,
            _ => break,
        }
    }
}

fn parse_name(chars: &[char], pos: &mut usize) -> Option<String> {
    if *pos >= chars.len() {
        return None;
    }

    if chars[*pos].is_ascii_digit() {
        let mut len_str = String::new();
        while *pos < chars.len() && chars[*pos].is_ascii_digit() {
            len_str.push(chars[*pos]);
            *pos += 1;
        }
        let len: usize = len_str.parse().ok()?;
        let name: String = chars[*pos..*pos + len].iter().collect();
        *pos += len;
        Some(name)
    } else if chars[*pos] == 'L' {
        *pos += 1;
        let name = parse_name(chars, pos)?;
        Some(format!("local::{}", name))
    } else {
        parse_std_substitution(chars, pos)
    }
}

fn parse_nested_name(chars: &[char], pos: &mut usize) -> Option<(Vec<String>, String)> {
    let mut parts = Vec::new();

    loop {
        if *pos >= chars.len() {
            return None;
        }

        if chars[*pos] == 'E' {
            *pos += 1;
            break;
        }

        if let Some(part) = parse_name(chars, pos) {
            parts.push(part);
        } else {
            break;
        }
    }

    if parts.is_empty() {
        None
    } else {
        let name = parts.pop()?;
        Some((parts, name))
    }
}

fn parse_template_args(chars: &[char], pos: &mut usize) -> Vec<TypeNode> {
    let mut args = Vec::new();
    *pos += 1;

    while *pos < chars.len() && chars[*pos] != 'E' {
        if let Some(ty) = parse_itanium_type_arg(chars, pos) {
            args.push(ty);
        } else {
            break;
        }
    }

    if *pos < chars.len() && chars[*pos] == 'E' {
        *pos += 1;
    }

    args
}

fn parse_itanium_type_arg(chars: &[char], pos: &mut usize) -> Option<TypeNode> {
    parse_builtin_type(chars, pos)
}

fn parse_std_substitution(chars: &[char], pos: &mut usize) -> Option<String> {
    if *pos + 1 >= chars.len() {
        return None;
    }

    let sub = &chars[*pos..*pos + 2];
    let s: String = sub.iter().collect();

    match s.as_str() {
        "St" => {
            *pos += 2;
            Some("std".to_string())
        }
        "Sb" => {
            *pos += 2;
            Some("std::basic_string".to_string())
        }
        "Ss" => {
            *pos += 2;
            Some("std::string".to_string())
        }
        "Si" => {
            *pos += 2;
            Some("std::istream".to_string())
        }
        "So" => {
            *pos += 2;
            Some("std::ostream".to_string())
        }
        "Sd" => {
            *pos += 2;
            Some("std::iostream".to_string())
        }
        _ => None,
    }
}

pub fn parse_builtin_type(chars: &[char], pos: &mut usize) -> Option<TypeNode> {
    if *pos >= chars.len() {
        return None;
    }

    let c = chars[*pos];
    *pos += 1;

    match c {
        'v' => Some(TypeNode::Void),
        'b' => Some(TypeNode::Bool),
        'c' => Some(TypeNode::Char),
        'a' => Some(TypeNode::SignedChar),
        'h' => Some(TypeNode::UnsignedChar),
        's' => Some(TypeNode::Short),
        't' => Some(TypeNode::UnsignedShort),
        'i' => Some(TypeNode::Int),
        'j' => Some(TypeNode::UnsignedInt),
        'l' => Some(TypeNode::Long),
        'm' => Some(TypeNode::UnsignedLong),
        'x' => Some(TypeNode::LongLong),
        'y' => Some(TypeNode::UnsignedLongLong),
        'n' => Some(TypeNode::Int128),
        'o' => Some(TypeNode::UInt128),
        'f' => Some(TypeNode::Float),
        'd' => Some(TypeNode::Double),
        'e' => Some(TypeNode::LongDouble),
        'w' => Some(TypeNode::WCharT),
        'D' => {
            if *pos < chars.len() {
                match chars[*pos] {
                    'c' => { *pos += 1; Some(TypeNode::Char8T) }
                    's' => { *pos += 1; Some(TypeNode::Char16T) }
                    'i' => { *pos += 1; Some(TypeNode::Char32T) }
                    'f' => { *pos += 1; Some(TypeNode::Float) }
                    _ => Some(TypeNode::Unknown("D".to_string())),
                }
            } else {
                Some(TypeNode::Unknown("D".to_string()))
            }
        }
        'K' => {
            let inner = parse_builtin_type(chars, pos)?;
            Some(TypeNode::Const(Box::new(inner)))
        }
        'V' => {
            let inner = parse_builtin_type(chars, pos)?;
            Some(TypeNode::Volatile(Box::new(inner)))
        }
        'R' => {
            let inner = parse_builtin_type(chars, pos)?;
            Some(TypeNode::LValueRef(Box::new(inner)))
        }
        'O' => {
            let inner = parse_builtin_type(chars, pos)?;
            Some(TypeNode::RValueRef(Box::new(inner)))
        }
        'P' => {
            let inner = parse_builtin_type(chars, pos)?;
            Some(TypeNode::Pointer(Box::new(inner)))
        }
        'r' => {
            let inner = parse_builtin_type(chars, pos)?;
            Some(TypeNode::Restrict(Box::new(inner)))
        }
        'N' => {
            let mut names = Vec::new();
            while *pos < chars.len() && chars[*pos] != 'E' {
                if let Some(name) = parse_name(chars, pos) {
                    names.push(name);
                } else {
                    break;
                }
            }
            if *pos < chars.len() && chars[*pos] == 'E' {
                *pos += 1;
            }
            if names.len() >= 2 {
                let name = names.pop()?;
                Some(TypeNode::Qualified {
                    scope: names,
                    name,
                })
            } else if !names.is_empty() {
                Some(TypeNode::Class(names[0].clone()))
            } else {
                None
            }
        }
        _ => {
            if c.is_ascii_digit() {
                *pos -= 1;
                let name = parse_name(chars, pos)?;
                Some(TypeNode::Class(name))
            } else {
                Some(TypeNode::Unknown(c.to_string()))
            }
        }
    }
}

pub fn extract_function_params_from_demangled(demangled: &str) -> Vec<TypeNode> {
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
                let ty = parse_type_from_string(current.trim());
                params.push(ty);
                current.clear();
            }
            _ => {
                current.push(ch);
            }
        }
    }

    if !current.trim().is_empty() {
        let ty = parse_type_from_string(current.trim());
        params.push(ty);
    }

    params
}

fn parse_type_from_string(s: &str) -> TypeNode {
    match s {
        "void" => TypeNode::Void,
        "bool" => TypeNode::Bool,
        "char" => TypeNode::Char,
        "signed char" => TypeNode::SignedChar,
        "unsigned char" => TypeNode::UnsignedChar,
        "short" | "short int" | "signed short" | "signed short int" => TypeNode::Short,
        "unsigned short" | "unsigned short int" => TypeNode::UnsignedShort,
        "int" | "signed int" | "signed" => TypeNode::Int,
        "unsigned" | "unsigned int" => TypeNode::UnsignedInt,
        "long" | "long int" | "signed long" | "signed long int" => TypeNode::Long,
        "unsigned long" | "unsigned long int" => TypeNode::UnsignedLong,
        "long long" | "long long int" | "signed long long" | "signed long long int" => TypeNode::LongLong,
        "unsigned long long" | "unsigned long long int" => TypeNode::UnsignedLongLong,
        "float" => TypeNode::Float,
        "double" => TypeNode::Double,
        "long double" => TypeNode::LongDouble,
        "wchar_t" => TypeNode::WCharT,
        "char8_t" => TypeNode::Char8T,
        "char16_t" => TypeNode::Char16T,
        "char32_t" => TypeNode::Char32T,
        "std::nullptr_t" | "nullptr_t" => TypeNode::NullptrT,
        _ => {
            if let Some(inner) = s.strip_suffix('*') {
                TypeNode::Pointer(Box::new(parse_type_from_string(inner.trim())))
            } else if let Some(inner) = s.strip_suffix("const*") {
                TypeNode::Pointer(Box::new(TypeNode::Const(Box::new(parse_type_from_string(inner.trim())))))
            } else if let Some(inner) = s.strip_suffix(" volatile*") {
                TypeNode::Pointer(Box::new(TypeNode::Volatile(Box::new(parse_type_from_string(inner.trim())))))
            } else if let Some(inner) = s.strip_suffix('&') {
                TypeNode::LValueRef(Box::new(parse_type_from_string(inner.trim())))
            } else if let Some(inner) = s.strip_suffix("&&") {
                TypeNode::RValueRef(Box::new(parse_type_from_string(inner.trim_end_matches('&').trim())))
            } else if s.ends_with(" const") {
                TypeNode::Const(Box::new(parse_type_from_string(s.trim_end_matches(" const").trim())))
            } else if s.ends_with(" volatile") {
                TypeNode::Volatile(Box::new(parse_type_from_string(s.trim_end_matches(" volatile").trim())))
            } else if s.contains("::") {
                let parts: Vec<&str> = s.split("::").collect();
                let name = parts.last().unwrap_or(&"").to_string();
                let scope = parts[..parts.len()-1].iter().map(|p| p.to_string()).collect();
                TypeNode::Qualified { scope, name }
            } else if s.contains('<') && s.contains('>') {
                TypeNode::Unknown(s.to_string())
            } else if s.starts_with("struct ") {
                TypeNode::Struct(s.trim_start_matches("struct ").to_string())
            } else if s.starts_with("class ") {
                TypeNode::Class(s.trim_start_matches("class ").to_string())
            } else if s.starts_with("enum ") {
                TypeNode::Enum(s.trim_start_matches("enum ").to_string())
            } else if s.starts_with("union ") {
                TypeNode::Union(s.trim_start_matches("union ").to_string())
            } else {
                TypeNode::Typedef(s.to_string())
            }
        }
    }
}
