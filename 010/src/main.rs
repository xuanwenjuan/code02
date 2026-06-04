use clap::Parser;
use std::path::PathBuf;

use proto_rewerse::analyzer;
use proto_rewerse::fuzz_session::FuzzSession;
use proto_rewerse::loader::PacketStream;
use proto_rewerse::tui_app::App;

#[derive(Parser, Debug)]
#[command(name = "proto-rewerse", version, about = "Binary Protocol Reverse Engineering Tool (CLI + TUI)")]
struct Args {
    #[command(subcommand)]
    command: Option<Commands>,

    #[arg(short, long, help = "Input pcap file or raw binary file")]
    input: Option<PathBuf>,

    #[arg(short, long, help = "Analyze and output text report (non-interactive)")]
    analyze: bool,

    #[arg(long, help = "Protocol name for Lua dissector")]
    protocol: Option<String>,

    #[arg(long, help = "Port number for Lua dissector", default_value_t = 9999)]
    port: u16,

    #[arg(long, help = "Export Wireshark Lua dissector to file")]
    export_lua: Option<String>,
}

#[derive(clap::Subcommand, Debug)]
enum Commands {
    Analyze {
        #[arg(short, long)]
        input: PathBuf,
        #[arg(long)]
        protocol: Option<String>,
        #[arg(long, default_value_t = 9999)]
        port: u16,
        #[arg(long)]
        output: Option<String>,
    },
    Export {
        #[arg(short, long)]
        input: PathBuf,
        #[arg(long)]
        protocol: Option<String>,
        #[arg(long, default_value_t = 9999)]
        port: u16,
        #[arg(short, long)]
        output: Option<String>,
    },
    Tui {
        #[arg(short, long)]
        input: PathBuf,
    },
    Fuzz {
        #[arg(short, long)]
        input: PathBuf,
        #[arg(long, help = "Target binary to fuzz")]
        target: Option<PathBuf>,
        #[arg(long, default_value_t = 10000)]
        iterations: u64,
        #[arg(long, default_value_t = 5)]
        timeout: u64,
        #[arg(long, default_value_t = 42)]
        seed: u64,
        #[arg(long)]
        protocol: Option<String>,
        #[arg(long, help = "File argument placeholder in target args")]
        file_arg: Option<String>,
        #[arg(long, num_args = 0.., help = "Target arguments")]
        target_args: Vec<String>,
    },
}

fn main() {
    let args = Args::parse();

    let result = match args.command {
        Some(Commands::Analyze { input, protocol, port, output }) => {
            run_analyze(&input, protocol.as_deref().unwrap_or("unknown"), port, output.as_deref())
        }
        Some(Commands::Export { input, protocol, port, output }) => {
            run_export(&input, protocol.as_deref().unwrap_or("unknown"), port, output.as_deref())
        }
        Some(Commands::Tui { input }) => {
            run_tui(&input)
        }
        Some(Commands::Fuzz { input, target, iterations, timeout, seed, protocol, file_arg, target_args }) => {
            run_fuzz_cli(&input, target, iterations, timeout, seed, protocol.as_deref(), file_arg, target_args)
        }
        None => {
            if let Some(input) = args.input {
                if args.analyze {
                    let proto = args.protocol.as_deref().unwrap_or("unknown");
                    if let Some(output) = args.export_lua {
                        run_export(&input, proto, args.port, Some(&output))
                    } else {
                        run_analyze(&input, proto, args.port, None)
                    }
                } else {
                    run_tui(&input)
                }
            } else {
                eprintln!("Error: No input file specified. Use --input or a subcommand.");
                eprintln!("Run with --help for usage information.");
                std::process::exit(1);
            }
        }
    };

    if let Err(e) = result {
        eprintln!("Error: {}", e);
        std::process::exit(1);
    }
}

fn load_stream(input: &PathBuf) -> Result<PacketStream, String> {
    let ext = input
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    if ext == "pcap" || ext == "pcapng" {
        PacketStream::from_pcap(input).map_err(|e| format!("Failed to load pcap: {}", e))
    } else {
        let data = std::fs::read(input).map_err(|e| format!("Failed to read file: {}", e))?;
        let source = input
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "raw".to_string());
        Ok(PacketStream::from_raw_bytes(data, source))
    }
}

fn run_analyze(input: &PathBuf, protocol: &str, port: u16, output: Option<&str>) -> Result<(), String> {
    let stream = load_stream(input)?;
    let data = stream.first_packet_data().to_vec();

    eprintln!("Loaded {} packets (first: {} bytes)", stream.packets.len(), data.len());

    let mut tree = analyzer::analyze(&data);
    tree.fill_gaps();

    let report = tree.to_text();
    match output {
        Some(path) => {
            std::fs::write(path, &report).map_err(|e| format!("Write error: {}", e))?;
            eprintln!("Report saved to {}", path);
        }
        None => println!("{}", report),
    }

    let lua = proto_rewerse::lua_gen::generate_lua_dissector(&tree, protocol, port);
    let lua_path = output.map_or_else(|| format!("{}_dissector.lua", protocol), |p| p.replace(".txt", ".lua"));
    std::fs::write(&lua_path, &lua).map_err(|e| format!("Lua write error: {}", e))?;
    eprintln!("Lua dissector saved to {}", lua_path);

    Ok(())
}

fn run_export(input: &PathBuf, protocol: &str, port: u16, output: Option<&str>) -> Result<(), String> {
    let stream = load_stream(input)?;
    let data = stream.first_packet_data().to_vec();

    let mut tree = analyzer::analyze(&data);
    tree.fill_gaps();

    let lua = proto_rewerse::lua_gen::generate_lua_dissector(&tree, protocol, port);

    match output {
        Some(path) => {
            std::fs::write(path, &lua).map_err(|e| format!("Write error: {}", e))?;
            eprintln!("Lua dissector saved to {}", path);
        }
        None => println!("{}", lua),
    }

    Ok(())
}

fn run_tui(input: &PathBuf) -> Result<(), String> {
    let stream = load_stream(input)?;
    let data = stream.first_packet_data().to_vec();

    let tree = analyzer::analyze(&data);

    let mut app = App::new(stream, tree);

    let mut terminal = ratatui::init();
    terminal.clear().map_err(|e| format!("Terminal error: {}", e))?;

    let result = run_app(&mut terminal, &mut app);

    ratatui::restore();

    result
}

fn run_app(
    terminal: &mut ratatui::Terminal<ratatui::backend::CrosstermBackend<std::io::Stdout>>,
    app: &mut App,
) -> Result<(), String> {
    loop {
        terminal
            .draw(|f| app.draw(f))
            .map_err(|e| format!("Draw error: {}", e))?;

        app.tick_fuzz();

        if crossterm::event::poll(std::time::Duration::from_millis(50))
            .map_err(|e| format!("Event poll error: {}", e))?
        {
            if let crossterm::event::Event::Key(key) =
                crossterm::event::read().map_err(|e| format!("Event read error: {}", e))?
            {
                if key.kind == crossterm::event::KeyEventKind::Press {
                    app.handle_key(key);
                }
            }
        }

        if app.should_exit {
            return Ok(());
        }
    }
}

fn run_fuzz_cli(
    input: &PathBuf,
    target: Option<PathBuf>,
    iterations: u64,
    timeout: u64,
    seed: u64,
    protocol: Option<&str>,
    file_arg: Option<String>,
    target_args: Vec<String>,
) -> Result<(), String> {
    let stream = load_stream(input)?;
    let data = stream.first_packet_data().to_vec();

    eprintln!("Loaded {} bytes from {}", data.len(), input.display());

    let mut tree = analyzer::analyze(&data);
    tree.fill_gaps();

    let proto = protocol.unwrap_or("unknown");
    eprintln!("Protocol: {}", proto);
    eprintln!("Detected {} fields", tree.boundaries.len());

    let mut session = FuzzSession::new(data, tree, seed);
    session.max_iterations = iterations;

    if let Some(target_path) = target {
        eprintln!("Target: {}", target_path.display());
        session.set_target(target_path, target_args, timeout, file_arg);
    } else {
        eprintln!("No target specified. Running in generation-only mode.");
        eprintln!("(Mutated packets will be saved to crashes/ directory)");
    }

    session.start();
    eprintln!("Fuzzing started ({} iterations, seed={})...", iterations, seed);

    let batch_size = 100;
    loop {
        let completed = session.tick_batch(batch_size);
        if completed == 0 {
            break;
        }

        let stats = &session.stats;
        if stats.total_iterations % 1000 == 0 {
            eprintln!(
                "[{}] iter={} crashes={} timeouts={} speed={:.0}/s",
                proto,
                stats.total_iterations,
                stats.total_crashes,
                stats.total_timeouts,
                stats.iterations_per_sec,
            );
        }
    }

    let report = session.export_report();
    println!("{}", report);

    let report_path = "fuzz_report.txt";
    std::fs::write(report_path, &report).map_err(|e| format!("Write error: {}", e))?;
    eprintln!("Full report saved to {}", report_path);

    Ok(())
}
