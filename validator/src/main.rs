//! Command line front end for the validator.
//!
//!   pll-validator group                     the maths: how big is the last-layer group
//!   pll-validator cases [--rings]           the 21 cases, optionally as pictures
//!   pll-validator ring <12 letters>         is this picture a real state, and which case
//!   pll-validator layout [panel|geometry]   does a renderer put stickers where physics says
//!   pll-validator picture <12> [--layout]   what does the drawn picture actually show
//!   pll-validator audit                     all 84 pictures, through both layouts
//!   pll-validator chart <file>              rings from an outside source, one per line
//!
//! Exit status is 1 whenever something is not a reachable cube, so this can be
//! used in a test pipeline.

use pll_validator::*;
use std::collections::BTreeMap;
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        usage();
        return ExitCode::from(2);
    }
    let cmd = args[0].as_str();
    let rest = &args[1..];
    match cmd {
        "group" => group_cmd(),
        "cases" => cases_cmd(rest),
        "ring" => ring_cmd(rest),
        "layout" => layout_cmd(rest),
        "picture" => picture_cmd(rest),
        "audit" => audit_cmd(),
        "chart" => chart_cmd(rest),
        _ => {
            usage();
            ExitCode::from(2)
        }
    }
}

fn usage() {
    eprintln!("{}", include_str!("usage.txt"));
}

fn group_cmd() -> ExitCode {
    let g = group();
    println!("states reachable with the 21 algorithms and their inverses: {}", g.len());
    println!("24 * 24 / 2 (all last-layer permutations of equal parity):     {}", 24 * 24 / 2);

    // AUF classes, computed here from the U orbits rather than from any helper
    let mut seen: std::collections::BTreeSet<St> = Default::default();
    let mut classes = 0;
    for s in &g {
        if seen.contains(s) {
            continue;
        }
        classes += 1;
        for k in 0..4 {
            seen.insert(apply(s, &[Move { layer: 1, axis: 1, turns: -(k as i32) }]));
        }
    }
    println!("classes up to a turn of the top layer:                        {}", classes);

    let mut covered: std::collections::BTreeSet<St> = Default::default();
    let mut sizes = BTreeMap::new();
    for c in CASES.iter() {
        let cls = class_of(c);
        sizes.insert(c.id, cls.len());
        covered.extend(cls);
    }
    let solved_orbit = (0..4)
        .filter(|&k| apply(&SOLVED, &[Move { layer: 1, axis: 1, turns: -(k as i32) }]) != SOLVED)
        .count();
    println!(
        "states covered by the 21 case classes (AUF before and after):  {} of {}",
        covered.len(),
        g.len()
    );
    println!(
        "uncovered: the {} states that are solved up to a turn of the top layer (not a PLL case)",
        g.len() - covered.len()
    );
    println!("class sizes: {:?}", sizes);
    let _ = solved_orbit;

    // parity characterization: every reachable state has equal corner/edge parity
    let bad = g.iter().filter(|s| check(s).is_err()).count();
    println!("group members that fail the cube's own legality rules:        {}", bad);
    ExitCode::SUCCESS
}

fn cases_cmd(rest: &[String]) -> ExitCode {
    let rings = rest.iter().any(|a| a == "--rings");
    for (id, k, ring, st) in presentations() {
        let c = classify(&st);
        if rings {
            println!("{:<3} U^{}  {}  -> {}", id, k, ring_string(&ring), c.case.unwrap_or("?"));
        } else {
            println!("{:<3}  {}", id, CASES.iter().find(|c| c.id == id).unwrap().alg);
        }
    }
    ExitCode::SUCCESS
}

fn parse_layout_arg(rest: &[String]) -> Layout {
    let name = rest
        .iter()
        .position(|a| a == "--layout")
        .and_then(|i| rest.get(i + 1))
        .map(|s| s.as_str())
        .unwrap_or("panel");
    match name {
        "panel" => Layout::panel(),
        "shipped" => Layout::panel_shipped_bug(),
        "geometry" => Layout::geometry(),
        other => {
            eprintln!("unknown layout {} (panel or geometry)", other);
            std::process::exit(2);
        }
    }
}

fn layout_cmd(rest: &[String]) -> ExitCode {
    let layout = parse_layout_arg(rest);
    println!("layout: {}", layout.name);
    let truth = Layout::geometry();
    println!(
        "{:<6} {:<14} {:<14} {}",
        "wall", "as drawn", "physics", "cell order"
    );
    for w in &layout.walls {
        let t = truth.walls.iter().find(|x| x.key == w.key).unwrap();
        let mark = if t.ring == w.ring { "ok" } else { "MISMATCH" };
        println!(
            "{:<6} {:<14} {:<14} {} -> {}  {}",
            w.key,
            format!("{:?}", w.ring),
            format!("{:?}", t.ring),
            corner_name(w.a),
            corner_name(w.b),
            mark
        );
    }
    let bad = layout.disagreements();
    if bad.is_empty() {
        println!("\nevery wall puts its stickers where the physics says they belong");
        ExitCode::SUCCESS
    } else {
        println!("\n{}", bad.join("\n"));
        ExitCode::from(1)
    }
}

fn corner_name(c: (i8, i8)) -> &'static str {
    match c {
        TL => "top-left",
        TR => "top-right",
        BR => "bottom-right",
        BL => "bottom-left",
        _ => "?",
    }
}

fn ring_cmd(rest: &[String]) -> ExitCode {
    let text = rest.iter().find(|a| !a.starts_with("--"));
    let text = match text {
        Some(t) => t,
        None => {
            eprintln!("ring needs 12 letters, e.g. FRBRBLFFBLLR");
            return ExitCode::from(2);
        }
    };
    let ring = parse_ring(text);
    let st = match state_from_ring(&ring) {
        Ok(s) => s,
        Err(e) => {
            println!("{}: {}", text, e);
            return ExitCode::from(1);
        }
    };
    match check(&st) {
        Ok(()) => println!("{}: a legal cube state", ring_string(&ring)),
        Err(e) => {
            println!("{}: NOT a cube state — {}", ring_string(&ring), e);
            return ExitCode::from(1);
        }
    }
    match classify(&st) {
        Classification { case: Some(id), auf_shift } => {
            println!(
                "  case: {}{}",
                id,
                match auf_shift {
                    Some(k) => format!("  ({} turns of the top layer from its reference picture)", k),
                    None => String::new(),
                }
            );
        }
        _ => println!("  case: none — this state is solved up to a turn of the top layer, so it is not a PLL case"),
    }
    ExitCode::SUCCESS
}

fn picture_cmd(rest: &[String]) -> ExitCode {
    let layout = parse_layout_arg(rest);
    let text = match rest.iter().find(|a| !a.starts_with("--") && **a != layout.name) {
        Some(t) => t.clone(),
        None => {
            eprintln!("picture needs 12 letters");
            return ExitCode::from(2);
        }
    };
    let ring = parse_ring(&text);
    let drawn = match layout.drawn_state(&ring) {
        Ok(s) => s,
        Err(e) => {
            println!("{}", e);
            return ExitCode::from(1);
        }
    };
    println!("ring as data:      {}", ring_string(&ring));
    match check(&state_from_ring(&ring).unwrap()) {
        Ok(()) => println!("ring as data:      a legal state"),
        Err(e) => println!("ring as data:      NOT legal — {}", e),
    }
    println!("as drawn by {}: {}", layout.name, ring_string(&ring_of(&drawn)));
    match check(&drawn) {
        Ok(()) => {
            println!("as drawn:          a legal state");
            match classify(&drawn) {
                Classification { case: Some(id), .. } => println!("as drawn:          case {}", id),
                _ => println!("as drawn:          no case"),
            }
            ExitCode::SUCCESS
        }
        Err(e) => {
            println!("as drawn:          NOT a state any cube can be in — {}", e);
            ExitCode::from(1)
        }
    }
}

fn audit_cmd() -> ExitCode {
    for name in ["geometry", "panel", "shipped"] {
        let layout = match name {
            "geometry" => Layout::geometry(),
            "shipped" => Layout::panel_shipped_bug(),
            _ => Layout::panel(),
        };
        let mut impossible = Vec::new();
        let mut mismatched = Vec::new();
        for (id, k, ring, st) in presentations() {
            let drawn = layout.drawn_state(&ring).unwrap();
            if let Err(e) = check(&drawn) {
                impossible.push(format!("{} U^{}: {}", id, k, e));
            }
            if layout.name.starts_with("geometry") && drawn != st {
                mismatched.push(format!("{} U^{}", id, k));
            }
        }
        println!(
            "{:<9} layout: {} of 84 drawn pictures are states no cube can be in",
            name,
            impossible.len()
        );
        for line in impossible.iter().take(6) {
            println!("   {}", line);
        }
        if impossible.len() > 6 {
            println!("   ... and {} more", impossible.len() - 6);
        }
        if !mismatched.is_empty() {
            println!("   also {} pictures disagree with the state they came from", mismatched.len());
        }
    }
    let bad = Layout::panel().disagreements();
    if bad.is_empty() {
        ExitCode::SUCCESS
    } else {
        println!("\npanel.js is wrong here:");
        for line in bad {
            println!("  {}", line);
        }
        ExitCode::from(1)
    }
}

fn chart_cmd(rest: &[String]) -> ExitCode {
    let path = match rest.first() {
        Some(p) => p,
        None => {
            eprintln!("chart needs a file: one 'Id RING' per line");
            return ExitCode::from(2);
        }
    };
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) => {
            eprintln!("{}: {}", path, e);
            return ExitCode::from(2);
        }
    };
    let mut bad = 0;
    let mut n = 0;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut it = line.split_whitespace();
        let id = it.next().unwrap_or("");
        let ring_txt = it.next().unwrap_or("");
        n += 1;
        let ring = parse_ring(ring_txt);
        let st = match state_from_ring(&ring) {
            Ok(s) => s,
            Err(e) => {
                println!("{:<3} {}: {}", id, ring_txt, e);
                bad += 1;
                continue;
            }
        };
        if let Err(e) = check(&st) {
            println!("{:<3} {}: NOT a cube state — {}", id, ring_txt, e);
            bad += 1;
            continue;
        }
        let got = classify(&st).case.unwrap_or("-");
        let flag = if got == id { "ok" } else { "MISMATCH" };
        println!("{:<3} {}: {} says {}", id, ring_txt, got, flag);
        if got != id {
            bad += 1;
        }
    }
    println!("\n{} pictures, {} problems", n, bad);
    if bad == 0 {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}
