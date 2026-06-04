use colored::*;
use std::collections::{HashMap, HashSet};

use crate::lib_info::*;
use crate::type_compat::{TypeCompatibilityChecker, Compatibility};

#[derive(Debug, Clone)]
pub enum AbiDiffKind {
    SymbolRemoved,
    SymbolAdded,
    SymbolRenamed { old_name: String, new_name: String },
    SymbolKindChanged { old: SymbolKind, new: SymbolKind },
    ReturnTypeChanged { old: Option<String>, new: Option<String>, reason: String },
    ParamsChanged { old: Vec<String>, new: Vec<String>, reason: String },
    VisibilityChanged { old: SymbolVisibility, new: SymbolVisibility },
    BindingChanged { old: SymbolBinding, new: SymbolBinding },
    SizeChanged { old: u64, new: u64 },
    VersionChanged { old: Option<String>, new: Option<String> },
    WeakChanged { old: bool, new: bool },
}

#[derive(Debug, Clone)]
pub struct AbiDiff {
    pub symbol_name: String,
    pub diffs: Vec<AbiDiffKind>,
    pub severity: DiffSeverity,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum DiffSeverity {
    Info,
    Warning,
    Error,
}

#[derive(Debug)]
pub struct DiffResult {
    pub old_path: String,
    pub new_path: String,
    pub diffs: Vec<AbiDiff>,
    pub only_in_old: Vec<SymbolInfo>,
    pub only_in_new: Vec<SymbolInfo>,
    pub common_count: usize,
    pub compatible_count: usize,
    pub compiler_warnings: Vec<String>,
}

pub fn diff_libraries(old: &LibInfo, new: &LibInfo, strict: bool, allow_narrowing: bool) -> DiffResult {
    let old_names: HashSet<&str> = old.exported_symbols
        .iter()
        .filter(|(_, sym)| !sym.is_import)
        .map(|(k, _)| k.as_str())
        .collect();
    let new_names: HashSet<&str> = new.exported_symbols
        .iter()
        .filter(|(_, sym)| !sym.is_import)
        .map(|(k, _)| k.as_str())
        .collect();

    let only_old: HashSet<&str> = old_names.difference(&new_names).copied().collect();
    let only_new: HashSet<&str> = new_names.difference(&old_names).copied().collect();
    let common: HashSet<&str> = old_names.intersection(&new_names).copied().collect();

    let only_in_old: Vec<SymbolInfo> = only_old
        .iter()
        .filter_map(|name| old.exported_symbols.get(*name).cloned())
        .collect();

    let only_in_new: Vec<SymbolInfo> = only_new
        .iter()
        .filter_map(|name| new.exported_symbols.get(*name).cloned())
        .collect();

    let mut diffs = Vec::new();
    let mut compatible_count = 0;

    let type_checker = TypeCompatibilityChecker::new()
        .strict_mode(strict)
        .allow_narrowing(allow_narrowing);

    let old_demangled: HashMap<String, &str> = old
        .exported_symbols
        .iter()
        .filter(|(_, v)| !v.is_import)
        .filter_map(|(k, v)| v.demangled.as_ref().map(|d| (d.clone(), k.as_str())))
        .collect();

    let new_demangled: HashMap<String, &str> = new
        .exported_symbols
        .iter()
        .filter(|(_, v)| !v.is_import)
        .filter_map(|(k, v)| v.demangled.as_ref().map(|d| (d.clone(), k.as_str())))
        .collect();

    for name in &common {
        let old_sym = &old.exported_symbols[*name];
        let new_sym = &new.exported_symbols[*name];

        let mut symbol_diffs = Vec::new();
        let mut max_severity = DiffSeverity::Info;

        if old_sym.kind != new_sym.kind {
            symbol_diffs.push(AbiDiffKind::SymbolKindChanged {
                old: old_sym.kind.clone(),
                new: new_sym.kind.clone(),
            });
            max_severity = max_severity.max(DiffSeverity::Error);
        }

        if old_sym.visibility != new_sym.visibility {
            symbol_diffs.push(AbiDiffKind::VisibilityChanged {
                old: old_sym.visibility.clone(),
                new: new_sym.visibility.clone(),
            });
            max_severity = max_severity.max(DiffSeverity::Warning);
        }

        if old_sym.binding != new_sym.binding {
            symbol_diffs.push(AbiDiffKind::BindingChanged {
                old: old_sym.binding.clone(),
                new: new_sym.binding.clone(),
            });
            max_severity = max_severity.max(DiffSeverity::Warning);
        }

        if old_sym.is_weak != new_sym.is_weak {
            symbol_diffs.push(AbiDiffKind::WeakChanged {
                old: old_sym.is_weak,
                new: new_sym.is_weak,
            });
            max_severity = max_severity.max(DiffSeverity::Warning);
        }

        if old_sym.size != new_sym.size && old_sym.size > 0 && new_sym.size > 0 {
            symbol_diffs.push(AbiDiffKind::SizeChanged {
                old: old_sym.size,
                new: new_sym.size,
            });
            max_severity = max_severity.max(DiffSeverity::Error);
        }

        if old_sym.version != new_sym.version {
            symbol_diffs.push(AbiDiffKind::VersionChanged {
                old: old_sym.version.clone(),
                new: new_sym.version.clone(),
            });
            max_severity = max_severity.max(DiffSeverity::Warning);
        }

        let return_type_compat = match (&old_sym.parsed_type, &new_sym.parsed_type) {
            (Some(old_ty), Some(new_ty)) => {
                Some(type_checker.check_types(old_ty, new_ty))
            }
            _ => None,
        };

        if let Some(compat) = return_type_compat {
            if !compat.is_compatible() {
                symbol_diffs.push(AbiDiffKind::ReturnTypeChanged {
                    old: old_sym.parsed_type.as_ref().map(|t| t.to_string()),
                    new: new_sym.parsed_type.as_ref().map(|t| t.to_string()),
                    reason: compat.message().unwrap_or("type mismatch").to_string(),
                });
                max_severity = max_severity.max(DiffSeverity::Error);
            } else if let Some(warning) = compat.message() {
                symbol_diffs.push(AbiDiffKind::ReturnTypeChanged {
                    old: old_sym.parsed_type.as_ref().map(|t| t.to_string()),
                    new: new_sym.parsed_type.as_ref().map(|t| t.to_string()),
                    reason: warning.to_string(),
                });
                max_severity = max_severity.max(DiffSeverity::Warning);
            }
        } else if old_sym.type_signature.as_ref().and_then(|t| t.return_type.as_ref())
            != new_sym.type_signature.as_ref().and_then(|t| t.return_type.as_ref())
        {
            symbol_diffs.push(AbiDiffKind::ReturnTypeChanged {
                old: old_sym.type_signature.as_ref().and_then(|t| t.return_type.clone()),
                new: new_sym.type_signature.as_ref().and_then(|t| t.return_type.clone()),
                reason: "string comparison".to_string(),
            });
            max_severity = max_severity.max(DiffSeverity::Error);
        }

        let params_compat = if !old_sym.params.is_empty() && !new_sym.params.is_empty() {
            if old_sym.params.len() != new_sym.params.len() {
                Some(Compatibility::Incompatible(format!(
                    "parameter count mismatch: {} vs {}",
                    old_sym.params.len(),
                    new_sym.params.len()
                )))
            } else {
                let mut all_compatible = true;
                let mut warnings = Vec::new();
                for (i, (old_p, new_p)) in old_sym.params.iter().zip(new_sym.params.iter()).enumerate() {
                    let compat = type_checker.check_types(old_p, new_p);
                    if !compat.is_compatible() {
                        all_compatible = false;
                        break;
                    } else if let Some(msg) = compat.message() {
                        warnings.push(format!("param {}: {}", i, msg));
                    }
                }
                if !all_compatible {
                    Some(Compatibility::Incompatible("parameter type mismatch".to_string()))
                } else if !warnings.is_empty() {
                    Some(Compatibility::CompatibleWithWarning(warnings.join(", ")))
                } else {
                    Some(Compatibility::Compatible)
                }
            }
        } else {
            None
        };

        if let Some(compat) = params_compat {
            if !compat.is_compatible() {
                symbol_diffs.push(AbiDiffKind::ParamsChanged {
                    old: old_sym.params.iter().map(|p| p.to_string()).collect(),
                    new: new_sym.params.iter().map(|p| p.to_string()).collect(),
                    reason: compat.message().unwrap_or("type mismatch").to_string(),
                });
                max_severity = max_severity.max(DiffSeverity::Error);
            } else if let Some(warning) = compat.message() {
                symbol_diffs.push(AbiDiffKind::ParamsChanged {
                    old: old_sym.params.iter().map(|p| p.to_string()).collect(),
                    new: new_sym.params.iter().map(|p| p.to_string()).collect(),
                    reason: warning.to_string(),
                });
                max_severity = max_severity.max(DiffSeverity::Warning);
            }
        } else if old_sym.type_signature.as_ref().map(|t| &t.param_types)
            != new_sym.type_signature.as_ref().map(|t| &t.param_types)
        {
            let old_params = old_sym
                .type_signature
                .as_ref()
                .map(|t| t.param_types.clone())
                .unwrap_or_default();
            let new_params = new_sym
                .type_signature
                .as_ref()
                .map(|t| t.param_types.clone())
                .unwrap_or_default();
            if !old_params.is_empty() || !new_params.is_empty() {
                symbol_diffs.push(AbiDiffKind::ParamsChanged {
                    old: old_params,
                    new: new_params,
                    reason: "string comparison".to_string(),
                });
                max_severity = max_severity.max(DiffSeverity::Error);
            }
        }

        if symbol_diffs.is_empty() {
            compatible_count += 1;
        } else {
            diffs.push(AbiDiff {
                symbol_name: name.to_string(),
                diffs: symbol_diffs,
                severity: max_severity,
            });
        }
    }

    let mut renamed_map: HashMap<String, String> = HashMap::new();
    for old_sym in &only_in_old {
        if let Some(ref dem) = old_sym.demangled {
            if let Some(&new_mangled) = new_demangled.get(dem) {
                renamed_map.insert(old_sym.name.clone(), new_mangled.to_string());
            }
        }
    }
    for new_sym in &only_in_new {
        if let Some(ref dem) = new_sym.demangled {
            if let Some(&old_mangled) = old_demangled.get(dem) {
                if !renamed_map.contains_key(old_mangled) {
                    renamed_map.insert(old_mangled.to_string(), new_sym.name.clone());
                }
            }
        }
    }

    for (old_name, new_name) in &renamed_map {
        if let (Some(old_sym), Some(new_sym)) = (
            old.exported_symbols.get(old_name),
            new.exported_symbols.get(new_name),
        ) {
            let mut symbol_diffs = vec![AbiDiffKind::SymbolRenamed {
                old_name: old_name.clone(),
                new_name: new_name.clone(),
            }];

            match (&old_sym.parsed_type, &new_sym.parsed_type) {
                (Some(old_ret), Some(new_ret)) => {
                    let ret_compat = type_checker.check_types(old_ret, new_ret);
                    if !ret_compat.is_compatible() {
                        symbol_diffs.push(AbiDiffKind::ReturnTypeChanged {
                            old: Some(old_ret.to_string()),
                            new: Some(new_ret.to_string()),
                            reason: ret_compat.message().unwrap_or("type mismatch").to_string(),
                        });
                    }
                }
                _ => {}
            }

            if old_sym.params.len() != new_sym.params.len() {
                symbol_diffs.push(AbiDiffKind::ParamsChanged {
                    old: old_sym.params.iter().map(|p| p.to_string()).collect(),
                    new: new_sym.params.iter().map(|p| p.to_string()).collect(),
                    reason: "parameter count mismatch".to_string(),
                });
            } else {
                for (i, (old_p, new_p)) in old_sym.params.iter().zip(new_sym.params.iter()).enumerate() {
                    let compat = type_checker.check_types(old_p, new_p);
                    if !compat.is_compatible() {
                        symbol_diffs.push(AbiDiffKind::ParamsChanged {
                            old: old_sym.params.iter().map(|p| p.to_string()).collect(),
                            new: new_sym.params.iter().map(|p| p.to_string()).collect(),
                            reason: format!("param {} type mismatch", i),
                        });
                        break;
                    }
                }
            }

            diffs.push(AbiDiff {
                symbol_name: format!("{} -> {}", old_name, new_name),
                diffs: symbol_diffs,
                severity: DiffSeverity::Error,
            });
        }
    }

    let renamed_old: HashSet<String> = renamed_map.keys().cloned().collect();
    let renamed_new: HashSet<String> = renamed_map.values().cloned().collect();

    let only_in_old: Vec<SymbolInfo> = only_in_old
        .into_iter()
        .filter(|s| !renamed_old.contains(&s.name))
        .collect();
    let only_in_new: Vec<SymbolInfo> = only_in_new
        .into_iter()
        .filter(|s| !renamed_new.contains(&s.name))
        .collect();

    for sym in &only_in_old {
        diffs.push(AbiDiff {
            symbol_name: sym.name.clone(),
            diffs: vec![AbiDiffKind::SymbolRemoved],
            severity: DiffSeverity::Error,
        });
    }

    for sym in &only_in_new {
        diffs.push(AbiDiff {
            symbol_name: sym.name.clone(),
            diffs: vec![AbiDiffKind::SymbolAdded],
            severity: DiffSeverity::Info,
        });
    }

    let mut compiler_warnings = Vec::new();
    if let (Some(old_ci), Some(new_ci)) = (&old.compiler_info, &new.compiler_info) {
        let result = crate::compiler::check_compiler_compatibility(old_ci, new_ci);
        compiler_warnings.extend(result.issues);
        compiler_warnings.extend(result.warnings);

        let checker = crate::compiler::CompilerCompatibilityChecker::new();
        let abi_boundary_issues = checker.check_crosses_abi_boundary(
            &old_ci.compiler,
            &new_ci.compiler,
        );
        compiler_warnings.extend(abi_boundary_issues);
    }

    diffs.sort_by(|a, b| b.severity.cmp(&a.severity));

    DiffResult {
        old_path: old.path.clone(),
        new_path: new.path.clone(),
        diffs,
        only_in_old,
        only_in_new,
        common_count: common.len(),
        compatible_count,
        compiler_warnings,
    }
}

pub fn print_diff_result(result: &DiffResult, json_output: bool) {
    if json_output {
        let json = serde_json::json!({
            "old_path": result.old_path,
            "new_path": result.new_path,
            "common_symbols": result.common_count,
            "compatible_symbols": result.compatible_count,
            "incompatible_symbols": result.diffs.iter().filter(|d| d.severity == DiffSeverity::Error).count(),
            "warnings": result.diffs.iter().filter(|d| d.severity == DiffSeverity::Warning).count(),
            "removed_symbols": result.only_in_old.len(),
            "added_symbols": result.only_in_new.len(),
            "compiler_warnings": result.compiler_warnings,
            "diffs": result.diffs.iter().map(|d| {
                let kind_strs: Vec<String> = d.diffs.iter().map(|k| format!("{:?}", k)).collect();
                serde_json::json!({
                    "symbol": d.symbol_name,
                    "severity": format!("{:?}", d.severity),
                    "changes": kind_strs,
                })
            }).collect::<Vec<_>>(),
        });
        println!("{}", serde_json::to_string_pretty(&json).unwrap());
        return;
    }

    println!("{}", "=".repeat(70));
    println!("  ABI Compatibility Report");
    println!("{}", "=".repeat(70));
    println!();

    println!("  {} {}", "Old:".cyan(), result.old_path);
    println!("  {} {}", "New:".cyan(), result.new_path);
    println!();

    println!("{}", "--- Summary ---".bold());
    println!("  Common symbols:     {}", result.common_count.to_string().cyan());
    println!("  Compatible:         {}", result.compatible_count.to_string().green());
    let error_count = result
        .diffs
        .iter()
        .filter(|d| d.severity == DiffSeverity::Error)
        .count();
    let warning_count = result
        .diffs
        .iter()
        .filter(|d| d.severity == DiffSeverity::Warning)
        .count();
    println!("  Incompatible:       {}", error_count.to_string().red());
    println!("  Warnings:           {}", warning_count.to_string().yellow());
    println!("  Removed symbols:    {}", result.only_in_old.len().to_string().red());
    println!("  Added symbols:      {}", result.only_in_new.len().to_string().green());
    println!();

    if !result.compiler_warnings.is_empty() {
        println!("{}", "--- Compiler Warnings ---".bold().yellow());
        for warning in &result.compiler_warnings {
            println!("  {} {}", "!".yellow(), warning.yellow());
        }
        println!();
    }

    if !result.diffs.is_empty() {
        println!("{}", "--- ABI Incompatibilities ---".bold());

        for diff in &result.diffs {
            let severity_str = match diff.severity {
                DiffSeverity::Error => "ERROR".red().bold().to_string(),
                DiffSeverity::Warning => "WARN ".yellow().bold().to_string(),
                DiffSeverity::Info => "INFO ".blue().bold().to_string(),
            };

            println!();
            println!("  [{}] {}", severity_str, diff.symbol_name.white().bold());

            for kind in &diff.diffs {
                match kind {
                    AbiDiffKind::SymbolRemoved => {
                        println!("    {} Symbol was removed (breaking change)", "x".red());
                    }
                    AbiDiffKind::SymbolAdded => {
                        println!("    {} Symbol was added (backward compatible)", "√".green());
                    }
                    AbiDiffKind::SymbolRenamed { old_name, new_name } => {
                        println!(
                            "    {} Symbol renamed: {} -> {}",
                            "↺".yellow(),
                            old_name.red(),
                            new_name.green()
                        );
                    }
                    AbiDiffKind::SymbolKindChanged { old, new } => {
                        println!("    {} Symbol kind changed: {:?} -> {:?}", "x".red(), old, new);
                    }
                    AbiDiffKind::ReturnTypeChanged { old, new, reason } => {
                        println!(
                            "    {} Return type changed: {} -> {} ({})",
                            "x".red(),
                            old.as_deref().unwrap_or("(unknown)").red(),
                            new.as_deref().unwrap_or("(unknown)").green(),
                            reason
                        );
                    }
                    AbiDiffKind::ParamsChanged { old, new, reason } => {
                        println!(
                            "    {} Parameters changed: ({}) -> ({}) ({})",
                            "x".red(),
                            old.join(", ").red(),
                            new.join(", ").green(),
                            reason
                        );
                    }
                    AbiDiffKind::VisibilityChanged { old, new } => {
                        println!("    {} Visibility changed: {:?} -> {:?}", "⚠".yellow(), old, new);
                    }
                    AbiDiffKind::BindingChanged { old, new } => {
                        println!("    {} Binding changed: {:?} -> {:?}", "⚠".yellow(), old, new);
                    }
                    AbiDiffKind::SizeChanged { old, new } => {
                        println!(
                            "    {} Object size changed: {} -> {} bytes",
                            "x".red(),
                            old.to_string().red(),
                            new.to_string().green()
                        );
                    }
                    AbiDiffKind::VersionChanged { old, new } => {
                        println!(
                            "    {} Symbol version changed: {} -> {}",
                            "⚠".yellow(),
                            old.as_deref().unwrap_or("(none)").yellow(),
                            new.as_deref().unwrap_or("(none)").green()
                        );
                    }
                    AbiDiffKind::WeakChanged { old, new } => {
                        println!("    {} Weak binding changed: {} -> {}", "⚠".yellow(), old, new);
                    }
                }
            }
        }
    }

    println!();
    println!("{}", "=".repeat(70));

    if error_count > 0 {
        println!("  {} ABI is INCOMPATIBLE: {} breaking change(s) detected", "x".red(), error_count);
    } else if !result.compiler_warnings.is_empty() {
        println!(
            "  {} ABI is COMPATIBLE with compiler warnings: {} warning(s)",
            "⚠".yellow(),
            result.compiler_warnings.len()
        );
    } else if warning_count > 0 {
        println!("  {} ABI is COMPATIBLE with warnings: {} warning(s)", "⚠".yellow(), warning_count);
    } else {
        println!("  {} ABI is COMPATIBLE", "√".green());
    }

    println!("{}", "=".repeat(70));
}
