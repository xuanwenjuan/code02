mod lib_info;
mod parser;
mod diff;
mod types;
mod msvc_demangle;
mod itanium_demangle;
mod type_compat;
mod compiler;

use clap::{Parser, Subcommand};
use colored::*;
use std::path::PathBuf;

use lib_info::*;
use parser::parse_library;
use diff::{diff_libraries, print_diff_result, DiffSeverity};

#[derive(Parser)]
#[command(name = "abi-checker")]
#[command(about = "Cross-language cross-platform native dependency ABI compatibility detection tool")]
#[command(version)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    #[command(about = "Analyze a single dynamic library's exported symbols and version info")]
    Analyze {
        #[arg(help = "Path to the dynamic library (.so/.dylib/.dll)")]
        lib: PathBuf,

        #[arg(long, help = "Output in JSON format")]
        json: bool,

        #[arg(long, help = "Show demangled names")]
        demangle: bool,

        #[arg(long, help = "Show compiler information")]
        compiler: bool,
    },
    #[command(about = "Compare two versions of the same library for ABI compatibility")]
    Diff {
        #[arg(help = "Path to the old version of the library")]
        old: PathBuf,

        #[arg(help = "Path to the new version of the library")]
        new: PathBuf,

        #[arg(long, help = "Output in JSON format")]
        json: bool,

        #[arg(long, help = "Enable strict type checking mode")]
        strict: bool,

        #[arg(long, help = "Allow type narrowing (potentially unsafe)")]
        allow_narrowing: bool,
    },
}

fn main() {
    let cli = Cli::parse();

    let result = match cli.command {
        Commands::Analyze { lib, json, demangle, compiler } => {
            analyze_library(&lib, json, demangle, compiler)
        }
        Commands::Diff { old, new, json, strict, allow_narrowing } => {
            diff_libraries_cmd(&old, &new, json, strict, allow_narrowing)
        }
    };

    if let Err(e) = result {
        eprintln!("{} {}", "Error:".red().bold(), e);
        std::process::exit(1);
    }
}

fn analyze_library(path: &PathBuf, json: bool, demangle: bool, show_compiler: bool) -> Result<(), String> {
    let lib_info = parse_library(path)?;

    if json {
        let output = serde_json::json!({
            "path": lib_info.path,
            "format": lib_info.format.as_str(),
            "arch": lib_info.arch,
            "soname": lib_info.soname,
            "needed_libs": lib_info.needed_libs,
            "exported_symbol_count": lib_info.exported_symbols.len(),
            "compiler": lib_info.compiler_info.as_ref().map(|c| serde_json::json!({
                "name": c.compiler.name(),
                "version": c.compiler.version_string(),
                "cxx_standard": c.cxx_standard,
                "optimization_level": c.optimization_level,
                "has_debug_info": c.has_debug_info,
            })),
            "symbols": lib_info.exported_symbols.values().map(|s| {
                serde_json::json!({
                    "name": s.name,
                    "demangled": s.demangled,
                    "kind": format!("{:?}", s.kind),
                    "visibility": format!("{:?}", s.visibility),
                    "binding": format!("{:?}", s.binding),
                    "size": s.size,
                    "version": s.version,
                    "is_weak": s.is_weak,
                    "is_import": s.is_import,
                    "type_signature": s.type_signature.as_ref().map(|t| serde_json::json!({
                        "return_type": t.return_type,
                        "param_types": t.param_types,
                        "raw": t.raw,
                    })),
                    "params": s.params.iter().map(|p| p.to_string()).collect::<Vec<_>>(),
                })
            }).collect::<Vec<_>>(),
            "version_info": lib_info.version_info.iter().map(|v| {
                serde_json::json!({
                    "version": v.version_name,
                    "parent": v.parent_version,
                    "symbol_count": v.symbols.len(),
                })
            }).collect::<Vec<_>>(),
        });
        println!("{}", serde_json::to_string_pretty(&output).unwrap());
        return Ok(());
    }

    println!("{}", "=".repeat(70));
    println!("  Library Analysis");
    println!("{}", "=".repeat(70));
    println!();

    println!("  {} {}", "Path:".cyan(), lib_info.path);
    println!("  {} {}", "Format:".cyan(), lib_info.format.as_str());
    if let Some(ref arch) = lib_info.arch {
        println!("  {} {}", "Architecture:".cyan(), arch);
    }
    if let Some(ref soname) = lib_info.soname {
        println!("  {} {}", "SONAME:".cyan(), soname);
    }
    if !lib_info.needed_libs.is_empty() {
        println!("  {} {}", "Dependencies:".cyan(), lib_info.needed_libs.join(", "));
    }
    println!(
        "  {} {}",
        "Exported Symbols:".cyan(),
        lib_info.exported_symbols.len().to_string().green()
    );
    println!();

    if show_compiler {
        if let Some(ref ci) = lib_info.compiler_info {
            println!("{}", "--- Compiler Information ---".bold());
            println!("  {} {}", "Compiler:".cyan(), ci.compiler);
            if let Some(ref std) = ci.cxx_standard {
                println!("  {} {}", "C++ Standard:".cyan(), std);
            }
            if let Some(ref opt) = ci.optimization_level {
                println!("  {} {}", "Optimization:".cyan(), opt);
            }
            println!("  {} {}", "Debug Info:".cyan(), ci.has_debug_info);
            println!();
        }
    }

    if !lib_info.version_info.is_empty() {
        println!("{}", "--- Symbol Versions ---".bold());
        for v in &lib_info.version_info {
            let parent = v.parent_version.as_deref().unwrap_or("(base)");
            println!(
                "  {} (parent: {}) - {} symbols",
                v.version_name.green(),
                parent.yellow(),
                v.symbols.len()
            );
        }
        println!();
    }

    println!("{}", "--- Exported Symbols ---".bold());

    let mut symbols: Vec<&SymbolInfo> = lib_info.exported_symbols.values().collect();
    symbols.sort_by(|a, b| a.name.cmp(&b.name));

    for sym in symbols {
        let kind_icon = match sym.kind {
            SymbolKind::Function => "F".purple(),
            SymbolKind::Object => "O".blue(),
            SymbolKind::Unknown => "?".dimmed(),
        };

        let name_display = if demangle {
            sym.display_name()
        } else {
            &sym.name
        };

        let version_str = sym
            .version
            .as_deref()
            .map(|v| format!("@{}", v))
            .unwrap_or_default();

        let binding_str = if sym.is_weak {
            " [W]".yellow().to_string()
        } else {
            String::new()
        };

        print!("  [{}] {}{}", kind_icon, name_display.white(), version_str.dimmed());
        print!("{}", binding_str);

        if sym.size > 0 {
            print!(" {}bytes{}", "(".dimmed(), sym.size.to_string().dimmed());
            print!("{}", ")".dimmed());
        }

        if !sym.params.is_empty() {
            let params: Vec<String> = sym.params.iter().map(|p| p.to_string()).collect();
            print!(" ({})", params.join(", ").cyan());
        } else if let Some(ref sig) = sym.type_signature {
            if !sig.param_types.is_empty() {
                print!(" ({})", sig.param_types.join(", ").cyan());
            }
        }

        println!();
    }

    println!();
    println!("{}", "=".repeat(70));

    Ok(())
}

fn diff_libraries_cmd(old_path: &PathBuf, new_path: &PathBuf, json: bool, strict: bool, allow_narrowing: bool) -> Result<(), String> {
    let old_info = parse_library(old_path)?;
    let new_info = parse_library(new_path)?;

    let result = diff_libraries(&old_info, &new_info, strict, allow_narrowing);
    print_diff_result(&result, json);

    if !result.diffs.is_empty()
        && result
            .diffs
            .iter()
            .any(|d| d.severity == DiffSeverity::Error)
    {
        std::process::exit(1);
    }

    Ok(())
}
