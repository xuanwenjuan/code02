use crate::types::TypeNode;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq)]
pub enum Compatibility {
    Compatible,
    CompatibleWithWarning(String),
    Incompatible(String),
}

impl Compatibility {
    pub fn is_compatible(&self) -> bool {
        match self {
            Compatibility::Compatible | Compatibility::CompatibleWithWarning(_) => true,
            Compatibility::Incompatible(_) => false,
        }
    }

    pub fn is_error(&self) -> bool {
        matches!(self, Compatibility::Incompatible(_))
    }

    pub fn message(&self) -> Option<&str> {
        match self {
            Compatibility::Compatible => None,
            Compatibility::CompatibleWithWarning(msg) => Some(msg),
            Compatibility::Incompatible(msg) => Some(msg),
        }
    }
}

pub struct TypeCompatibilityChecker {
    strict_mode: bool,
    allow_narrowing: bool,
    allow_cv_changes: bool,
    typedef_equivalents: HashMap<String, TypeNode>,
}

impl Default for TypeCompatibilityChecker {
    fn default() -> Self {
        Self::new()
    }
}

impl TypeCompatibilityChecker {
    pub fn new() -> Self {
        TypeCompatibilityChecker {
            strict_mode: false,
            allow_narrowing: false,
            allow_cv_changes: false,
            typedef_equivalents: HashMap::new(),
        }
    }

    pub fn strict_mode(mut self, strict: bool) -> Self {
        self.strict_mode = strict;
        self
    }

    pub fn allow_narrowing(mut self, allow: bool) -> Self {
        self.allow_narrowing = allow;
        self
    }

    pub fn allow_cv_changes(mut self, allow: bool) -> Self {
        self.allow_cv_changes = allow;
        self
    }

    pub fn add_typedef_equivalent(&mut self, typedef: String, equivalent: TypeNode) {
        self.typedef_equivalents.insert(typedef, equivalent);
    }

    pub fn check_types(&self, old: &TypeNode, new: &TypeNode) -> Compatibility {
        if old == new {
            return Compatibility::Compatible;
        }

        if self.allow_cv_changes {
            match (self.strip_cv(old), self.strip_cv(new)) {
                (Some(stripped_old), Some(stripped_new)) => {
                    if stripped_old == stripped_new {
                        return Compatibility::CompatibleWithWarning(
                            "CV qualifiers changed".to_string(),
                        );
                    }
                }
                _ => {}
            }
        }

        self.check_type_recursive(old, new)
    }

    fn check_type_recursive(&self, old: &TypeNode, new: &TypeNode) -> Compatibility {
        match (old, new) {
            (TypeNode::Int, TypeNode::Long) => {
                if self.strict_mode {
                    Compatibility::Incompatible("int -> long (width change)".to_string())
                } else {
                    Compatibility::CompatibleWithWarning(
                        "int promoted to long (widening, generally safe)".to_string(),
                    )
                }
            }
            (TypeNode::Long, TypeNode::Int) => {
                if self.allow_narrowing {
                    Compatibility::CompatibleWithWarning(
                        "long narrowed to int (potential data loss)".to_string(),
                    )
                } else {
                    Compatibility::Incompatible(
                        "long narrowed to int (potential data loss)".to_string(),
                    )
                }
            }
            (TypeNode::Float, TypeNode::Double) => Compatibility::CompatibleWithWarning(
                "float promoted to double (widening)".to_string(),
            ),
            (TypeNode::Double, TypeNode::Float) => {
                if self.allow_narrowing {
                    Compatibility::CompatibleWithWarning(
                        "double narrowed to float (precision loss)".to_string(),
                    )
                } else {
                    Compatibility::Incompatible(
                        "double narrowed to float (precision loss)".to_string(),
                    )
                }
            }
            (TypeNode::Pointer(old_inner), TypeNode::Pointer(new_inner)) => {
                self.check_pointer_types(old_inner, new_inner)
            }
            (TypeNode::LValueRef(old_inner), TypeNode::LValueRef(new_inner)) => {
                self.check_types(old_inner, new_inner)
            }
            (TypeNode::RValueRef(old_inner), TypeNode::RValueRef(new_inner)) => {
                self.check_types(old_inner, new_inner)
            }
            (TypeNode::LValueRef(_), TypeNode::RValueRef(_)) => Compatibility::Incompatible(
                "lvalue reference changed to rvalue reference".to_string(),
            ),
            (TypeNode::RValueRef(_), TypeNode::LValueRef(_)) => Compatibility::Incompatible(
                "rvalue reference changed to lvalue reference".to_string(),
            ),
            (TypeNode::Const(old_inner), TypeNode::Const(new_inner)) => {
                self.check_types(old_inner, new_inner)
            }
            (TypeNode::Volatile(old_inner), TypeNode::Volatile(new_inner)) => {
                self.check_types(old_inner, new_inner)
            }
            (TypeNode::Function { return_type: old_ret, params: old_params, is_variadic: old_var },
             TypeNode::Function { return_type: new_ret, params: new_params, is_variadic: new_var }) => {
                self.check_function_types(old_ret, old_params, *old_var, new_ret, new_params, *new_var)
            }
            (TypeNode::Qualified { scope: old_scope, name: old_name },
             TypeNode::Qualified { scope: new_scope, name: new_name }) => {
                if old_name != new_name {
                    Compatibility::Incompatible(format!(
                        "Qualified name mismatch: {} vs {}",
                        old_name, new_name
                    ))
                } else if old_scope != new_scope {
                    Compatibility::Incompatible(format!(
                        "Namespace/scope changed for {}: {:?} vs {:?}",
                        old_name, old_scope, new_scope
                    ))
                } else {
                    Compatibility::Compatible
                }
            }
            (TypeNode::Typedef(old_name), TypeNode::Typedef(new_name)) => {
                if old_name == new_name {
                    Compatibility::Compatible
                } else {
                    self.check_typedef_equivalents(old_name, new_name)
                }
            }
            (TypeNode::Typedef(name), other) | (other, TypeNode::Typedef(name)) => {
                self.check_typedef_against_type(name, other)
            }
            (TypeNode::Array(old_inner, _), TypeNode::Array(new_inner, _)) => {
                self.check_types(old_inner, new_inner)
            }
            (TypeNode::Struct(old_name), TypeNode::Struct(new_name))
            | (TypeNode::Class(old_name), TypeNode::Class(new_name))
            | (TypeNode::Union(old_name), TypeNode::Union(new_name))
            | (TypeNode::Enum(old_name), TypeNode::Enum(new_name)) => {
                if old_name == new_name {
                    Compatibility::Compatible
                } else {
                    Compatibility::Incompatible(format!(
                        "Type name mismatch: {} vs {}",
                        old_name, new_name
                    ))
                }
            }
            (TypeNode::Template { base: old_base, args: old_args },
             TypeNode::Template { base: new_base, args: new_args }) => {
                self.check_template_types(old_base, old_args, new_base, new_args)
            }
            (TypeNode::Unknown(old_str), TypeNode::Unknown(new_str)) => {
                if old_str == new_str {
                    Compatibility::Compatible
                } else {
                    Compatibility::Incompatible(format!(
                        "Unknown type mismatch: {} vs {}",
                        old_str, new_str
                    ))
                }
            }
            _ => Compatibility::Incompatible(format!(
                "Fundamental type mismatch: {:?} vs {:?}",
                old, new
            )),
        }
    }

    fn check_pointer_types(&self, old_inner: &TypeNode, new_inner: &TypeNode) -> Compatibility {
        if old_inner == new_inner {
            return Compatibility::Compatible;
        }

        match (old_inner, new_inner) {
            (TypeNode::Void, _) => Compatibility::CompatibleWithWarning(
                "void* changed to typed pointer (tighter type)".to_string(),
            ),
            (_, TypeNode::Void) => Compatibility::CompatibleWithWarning(
                "typed pointer changed to void* (looser type)".to_string(),
            ),
            (TypeNode::Char, TypeNode::SignedChar)
            | (TypeNode::SignedChar, TypeNode::Char)
            | (TypeNode::Char, TypeNode::UnsignedChar)
            | (TypeNode::UnsignedChar, TypeNode::Char) => {
                if self.strict_mode {
                    Compatibility::Incompatible(
                        "char pointer signedness changed".to_string(),
                    )
                } else {
                    Compatibility::CompatibleWithWarning(
                        "char pointer signedness changed (may affect aliasing)".to_string(),
                    )
                }
            }
            _ => self.check_types(old_inner, new_inner),
        }
    }

    fn check_function_types(
        &self,
        old_ret: &TypeNode,
        old_params: &[TypeNode],
        old_var: bool,
        new_ret: &TypeNode,
        new_params: &[TypeNode],
        new_var: bool,
    ) -> Compatibility {
        let ret_compat = self.check_types(old_ret, new_ret);

        if !ret_compat.is_compatible() {
            return Compatibility::Incompatible(format!(
                "Return type incompatible: {}",
                ret_compat.message().unwrap_or("")
            ));
        }

        if old_params.len() != new_params.len() {
            if old_var || new_var {
                return Compatibility::CompatibleWithWarning(
                    "Variadic function parameter count differs".to_string(),
                );
            } else {
                return Compatibility::Incompatible(format!(
                    "Parameter count mismatch: {} vs {}",
                    old_params.len(),
                    new_params.len()
                ));
            }
        }

        for (i, (old_p, new_p)) in old_params.iter().zip(new_params.iter()).enumerate() {
            let compat = self.check_types(old_p, new_p);
            if compat.is_error() {
                return Compatibility::Incompatible(format!(
                    "Parameter {} incompatible: {}",
                    i,
                    compat.message().unwrap_or("")
                ));
            }
        }

        if old_var != new_var {
            return Compatibility::CompatibleWithWarning(
                "Function variadic attribute changed".to_string(),
            );
        }

        if let Some(warning) = ret_compat.message() {
            Compatibility::CompatibleWithWarning(format!(
                "Return type changed: {}",
                warning
            ))
        } else {
            Compatibility::Compatible
        }
    }

    fn check_template_types(
        &self,
        old_base: &str,
        old_args: &[TypeNode],
        new_base: &str,
        new_args: &[TypeNode],
    ) -> Compatibility {
        if old_base != new_base {
            return Compatibility::Incompatible(format!(
                "Template base mismatch: {} vs {}",
                old_base, new_base
            ));
        }

        if old_args.len() != new_args.len() {
            return Compatibility::Incompatible(format!(
                "Template arity mismatch for {}: {} vs {}",
                old_base,
                old_args.len(),
                new_args.len()
            ));
        }

        for (i, (old_arg, new_arg)) in old_args.iter().zip(new_args.iter()).enumerate() {
            let compat = self.check_types(old_arg, new_arg);
            if compat.is_error() {
                return Compatibility::Incompatible(format!(
                    "Template argument {} incompatible: {}",
                    i,
                    compat.message().unwrap_or("")
                ));
            }
        }

        Compatibility::Compatible
    }

    fn check_typedef_equivalents(&self, old_name: &str, new_name: &str) -> Compatibility {
        let old_equiv = self.typedef_equivalents.get(old_name);
        let new_equiv = self.typedef_equivalents.get(new_name);

        match (old_equiv, new_equiv) {
            (Some(old_t), Some(new_t)) => self.check_types(old_t, new_t),
            _ => Compatibility::Incompatible(format!(
                "Typedef name mismatch: {} vs {}",
                old_name, new_name
            )),
        }
    }

    fn check_typedef_against_type(&self, typedef_name: &str, other: &TypeNode) -> Compatibility {
        if let Some(equiv) = self.typedef_equivalents.get(typedef_name) {
            self.check_types(equiv, other)
        } else {
            Compatibility::CompatibleWithWarning(format!(
                "Typedef {} vs concrete type (assuming equivalence)",
                typedef_name
            ))
        }
    }

    fn strip_cv(&self, ty: &TypeNode) -> Option<TypeNode> {
        match ty {
            TypeNode::Const(inner) => self.strip_cv(inner),
            TypeNode::Volatile(inner) => self.strip_cv(inner),
            TypeNode::Restrict(inner) => self.strip_cv(inner),
            other => Some(other.clone()),
        }
    }
}

pub fn are_types_compatible(old: &TypeNode, new: &TypeNode) -> bool {
    TypeCompatibilityChecker::new().check_types(old, new).is_compatible()
}

pub fn are_types_strictly_compatible(old: &TypeNode, new: &TypeNode) -> bool {
    TypeCompatibilityChecker::new()
        .strict_mode(true)
        .check_types(old, new)
        .is_compatible()
}
