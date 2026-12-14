//! Spike tool: capture a window's client area or a screen rectangle to a PNG and report the time.
//!   czno-capture-probe --hwnd <n> <out.png>
//!   czno-capture-probe --rect <x> <y> <w> <h> <out.png> [repeat]
use czno_capture::{capture_client, capture_rect, ensure_dpi_aware, Capture, ScreenRect};
use std::time::Instant;

fn save(c: &Capture, path: &str) {
    let f = std::fs::File::create(path).expect("create png");
    let mut enc = png::Encoder::new(std::io::BufWriter::new(f), c.width, c.height);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.write_header().unwrap().write_image_data(&c.rgba).unwrap();
}

fn load(path: &str) -> (u32, u32, Vec<u8>) {
    let dec = png::Decoder::new(std::io::BufReader::new(std::fs::File::open(path).expect("open png")));
    let mut r = dec.read_info().unwrap();
    let mut buf = vec![0; r.output_buffer_size().unwrap()];
    let info = r.next_frame(&mut buf).unwrap();
    let ch = match info.color_type {
        png::ColorType::Rgba => 4,
        png::ColorType::Rgb => 3,
        _ => panic!("unsupported png"),
    };
    let rgb = buf[..info.buffer_size()].chunks_exact(ch).flat_map(|p| [p[0], p[1], p[2]]).collect();
    (info.width, info.height, rgb)
}

/// `--compare a.png b.png`: share of identical pixels and of pixels within 2 levels per channel.
fn compare(a: &str, b: &str) {
    let (aw, ah, x) = load(a);
    let (bw, bh, y) = load(b);
    if (aw, ah) != (bw, bh) {
        println!("{{\"sizeA\":[{aw},{ah}],\"sizeB\":[{bw},{bh}]}}");
        return;
    }
    let n = (aw * ah) as usize;
    let (mut same, mut close) = (0usize, 0usize);
    for i in 0..n {
        let d = (0..3).map(|c| (x[i * 3 + c] as i32 - y[i * 3 + c] as i32).abs()).max().unwrap();
        if d == 0 { same += 1; }
        if d <= 2 { close += 1; }
    }
    println!("{{\"pixels\":{n},\"identicalPct\":{:.3},\"within2Pct\":{:.3}}}", same as f64 * 100.0 / n as f64, close as f64 * 100.0 / n as f64);
}

fn main() {
    ensure_dpi_aware();
    let a: Vec<String> = std::env::args().collect();
    if a.get(1).map(String::as_str) == Some("--compare") {
        compare(&a[2], &a[3]);
        return;
    }
    // `--wire in.png out.bin`: a saved screenshot in the capture wire format (to test the WebView side).
    if a.get(1).map(String::as_str) == Some("--wire") {
        let (w, h, rgb) = load(&a[2]);
        let rgba = rgb.chunks_exact(3).flat_map(|p| [p[0], p[1], p[2], 255]).collect();
        std::fs::write(&a[3], Capture { width: w, height: h, rgba }.to_wire()).expect("write wire");
        return;
    }
    let (cap, out, repeat): (Box<dyn Fn() -> Result<Capture, String>>, &str, usize) = match a.get(1).map(String::as_str) {
        Some("--hwnd") => {
            let h: isize = a[2].parse().expect("hwnd");
            (Box::new(move || capture_client(h)), a[3].as_str(), a.get(4).and_then(|s| s.parse().ok()).unwrap_or(1))
        }
        Some("--rect") => {
            let n = |i: usize| a[i].parse::<i32>().expect("number");
            let r = ScreenRect { x: n(2), y: n(3), width: n(4), height: n(5) };
            (Box::new(move || capture_rect(r)), a[6].as_str(), a.get(7).and_then(|s| s.parse().ok()).unwrap_or(1))
        }
        _ => {
            eprintln!("usage: czno-capture-probe --hwnd <n> <out.png> [repeat] | --rect <x> <y> <w> <h> <out.png> [repeat]");
            std::process::exit(2);
        }
    };
    let mut times = Vec::new();
    let mut last = None;
    for _ in 0..repeat {
        let t = Instant::now();
        let c = cap().unwrap_or_else(|e| {
            eprintln!("{e}");
            std::process::exit(1);
        });
        times.push(t.elapsed().as_secs_f64() * 1000.0);
        last = Some(c);
    }
    let c = last.unwrap();
    save(&c, out);
    times.sort_by(|x, y| x.partial_cmp(y).unwrap());
    println!("{{\"width\":{},\"height\":{},\"medianMs\":{:.1},\"minMs\":{:.1},\"maxMs\":{:.1}}}", c.width, c.height, times[times.len() / 2], times[0], times[times.len() - 1]);
}
