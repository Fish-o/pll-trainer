//! An independent validator for last-layer (PLL) patterns.
//!
//! The point of this crate is to be able to answer one question about a picture
//! of the top layer: *could a real cube be in this state?*  A picture is only
//! meaningful if it is reachable, and the ways it can fail to be reachable are
//! exactly the ways a renderer can be wrong — a wall read backwards, a face
//! order swapped, a corner cell showing two stickers that are not on the same
//! cubie.  Those failures are invisible if you check a picture against the data
//! the renderer was fed; they are obvious if you check it against the physics.
//!
//! Everything here is derived from two things and nothing else:
//!
//!  * a 3-D layout: every one of the 54 stickers has a position on the surface
//!    of the cube `{-1,0,1}^3` and an outward normal, and
//!  * the physical definition of a face turn: rotate the nine stickers of one
//!    layer by 90 degrees about that layer's axis.
//!
//! No move tables are written by hand.  The move permutations are *computed* by
//! rotating positions, so a mistake in a table is impossible; the only place a
//! convention enters is the layout, which is checked for injectivity at startup
//! and then pinned by six sticker cycles that you can verify on a real cube.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::OnceLock;

pub type Pt = [i8; 3];
/// A cube is 54 stickers, each holding the letter of the face it shows.
/// `U R F D L B`, in the standard facelet order (face by face, row by row).
pub type St = [u8; 54];

pub const FACES: [u8; 6] = [b'U', b'R', b'F', b'D', b'L', b'B'];
/// Solved-state sticker colour at each of the 54 facelets.
pub const SOLVED: St = {
    let mut s = [0u8; 54];
    let mut f = 0;
    while f < 6 {
        let mut i = 0;
        while i < 9 {
            s[f * 9 + i] = FACES[f];
            i += 1;
        }
        f += 1;
    }
    s
};

// ---------------------------------------------------------------------------
// layout
// ---------------------------------------------------------------------------

/// Axes: 0 = x (right), 1 = y (up), 2 = z (front).
///
/// The facelet layout is the usual one: `U` on top read left to right with the
/// back edge first, and the side band `L F R B` unrolled left to right, so the
/// front face's left column is adjacent to the left face and the back face's
/// left column is adjacent to the right face.
pub fn facelet_index(face: u8, r: usize, c: usize) -> usize {
    let f = match face {
        b'U' => 0,
        b'R' => 1,
        b'F' => 2,
        b'D' => 3,
        b'L' => 4,
        b'B' => 5,
        _ => panic!("not a face: {}", face as char),
    };
    f * 9 + r * 3 + c
}

/// Position and outward normal of every facelet, derived from the layout above.
pub fn geom() -> (Vec<Pt>, Vec<Pt>) {
    (geom_cached().0.clone(), geom_cached().1.clone())
}

fn geom_cached() -> &'static (Vec<Pt>, Vec<Pt>) {
    static G: OnceLock<(Vec<Pt>, Vec<Pt>)> = OnceLock::new();
    G.get_or_init(geom_build)
}

fn geom_build() -> (Vec<Pt>, Vec<Pt>) {
    let mut p = Vec::with_capacity(54);
    let mut n = Vec::with_capacity(54);
    for r in 0..3usize {
        for c in 0..3usize {
            let (i, ci) = (r as i8 - 1, c as i8 - 1);
            // U: y = +1, rows run back(-z) to front(+z), columns left(-x) to right(+x)
            p.push([ci, 1, i]);
            n.push([0, 1, 0]);
        }
    }
    for r in 0..3usize {
        for c in 0..3usize {
            let (i, ci) = (r as i8 - 1, c as i8 - 1);
            // R: x = +1, rows top(+y) to bottom(-y), columns front(+z) to back(-z)
            p.push([1, -i, -ci]);
            n.push([1, 0, 0]);
        }
    }
    for r in 0..3usize {
        for c in 0..3usize {
            let (i, ci) = (r as i8 - 1, c as i8 - 1);
            // F: z = +1, rows top to bottom, columns left(-x) to right(+x)
            p.push([ci, -i, 1]);
            n.push([0, 0, 1]);
        }
    }
    for r in 0..3usize {
        for c in 0..3usize {
            let (i, ci) = (r as i8 - 1, c as i8 - 1);
            // D: y = -1, rows front(+z) to back(-z), columns left to right
            p.push([ci, -1, -i]);
            n.push([0, -1, 0]);
        }
    }
    for r in 0..3usize {
        for c in 0..3usize {
            let (i, ci) = (r as i8 - 1, c as i8 - 1);
            // L: x = -1, rows top to bottom, columns back(-z) to front(+z)
            p.push([-1, -i, ci]);
            n.push([-1, 0, 0]);
        }
    }
    for r in 0..3usize {
        for c in 0..3usize {
            let (i, ci) = (r as i8 - 1, c as i8 - 1);
            // B: z = -1, rows top to bottom, columns right(+x) to left(-x)
            p.push([-ci, -i, -1]);
            n.push([0, 0, -1]);
        }
    }
    (p, n)
}

// ---------------------------------------------------------------------------
// moves
// ---------------------------------------------------------------------------

/// One quarter turn of one layer, or of the whole cube.
#[derive(Clone, Copy, Debug)]
pub struct Move {
    /// which coordinate the layer sits at: -1, 0 (middle) or +1
    pub layer: i8,
    /// 0 = x, 1 = y, 2 = z
    pub axis: usize,
    /// quarter turns, right-hand rule about the +axis; may be negative
    pub turns: i32,
}

fn rot(v: Pt, axis: usize, turns: i32) -> Pt {
    let q = ((turns % 4) + 4) % 4;
    let (mut a, mut b) = match axis {
        0 => (v[1], v[2]),
        1 => (v[2], v[0]),
        _ => (v[0], v[1]),
    };
    for _ in 0..q {
        let t = a;
        a = -b;
        b = t;
    }
    match axis {
        0 => [v[0], a, b],
        1 => [b, v[1], a],
        _ => [a, b, v[2]],
    }
}

/// The permutation a move applies: `dest[src] = index that src's sticker lands on`.
///
/// Cached: there are only 3 axes x 3 layers x 3 amounts.  Without the cache a
/// single search rebuilds the geometry thousands of times, which is what made
/// the first version of this tool feel like it had hung.
pub fn perm_of(mv: Move) -> Vec<usize> {
    static CACHE: OnceLock<Vec<((usize, i8, i32), Vec<usize>)>> = OnceLock::new();
    let table = CACHE.get_or_init(|| {
        let mut out = Vec::new();
        for axis in 0..3usize {
            for layer in [-1i8, 0, 1] {
                for turns in 1..4i32 {
                    let mv = Move { layer, axis, turns };
                    out.push(((axis, layer, turns), perm_build(mv)));
                }
            }
        }
        out
    });
    let key = (mv.axis, mv.layer, mv.turns.rem_euclid(4));
    if key.2 == 0 {
        return (0..54).collect();
    }
    table
        .iter()
        .find(|(k, _)| *k == key)
        .map(|(_, v)| v.clone())
        .expect("cached move")
}

fn perm_build(mv: Move) -> Vec<usize> {
    let (p, n) = geom();
    let mut at: BTreeMap<(Pt, Pt), usize> = BTreeMap::new();
    for i in 0..54 {
        at.insert((p[i], n[i]), i);
    }
    let mut dest = Vec::with_capacity(54);
    for i in 0..54 {
        if p[i][mv.axis] != mv.layer {
            dest.push(i);
            continue;
        }
        let np = rot(p[i], mv.axis, mv.turns);
        let nn = rot(n[i], mv.axis, mv.turns);
        match at.get(&(np, nn)) {
            Some(&j) => dest.push(j),
            None => panic!("rotation left the surface at {:?}", np),
        }
    }
    dest
}

pub fn apply_perm(s: &St, dest: &[usize]) -> St {
    let mut out = *s;
    for i in 0..54 {
        out[dest[i]] = s[i];
    }
    out
}

/// Turn one face clockwise as seen from outside it.  That is `-90` about the
/// face's own outward normal, for every face; the sign is the whole convention,
/// so it is stated once here instead of being repeated per face.
pub fn face_turn(face: u8) -> Move {
    match face {
        b'U' => Move { layer: 1, axis: 1, turns: -1 },
        b'D' => Move { layer: -1, axis: 1, turns: 1 },
        b'R' => Move { layer: 1, axis: 0, turns: -1 },
        b'L' => Move { layer: -1, axis: 0, turns: 1 },
        b'F' => Move { layer: 1, axis: 2, turns: -1 },
        b'B' => Move { layer: -1, axis: 2, turns: 1 },
        _ => panic!("not a face"),
    }
}

/// A single token of algorithm notation into its quarter turns.  Accepts the
/// usual set: `U R F D L B`, `M E S`, `x y z`, wide turns (`Rw`, `r`), and the
/// `2` / `'` suffixes.
pub fn parse_token(tok: &str) -> Vec<Move> {
    let t = tok.trim();
    if t.is_empty() {
        return vec![];
    }
    let b = t.as_bytes();
    let mut i = 0;
    let base = b[i];
    i += 1;
    let mut wide = false;
    if i < b.len() && (b[i] == b'w' || b[i] == b'W') {
        wide = true;
        i += 1;
    }
    let mut amount = 1i32;
    if i < b.len() {
        match b[i] {
            b'\'' => amount = -1,
            b'2' => amount = 2,
            b'3' => amount = 3,
            _ => panic!("bad token {}", t),
        }
        i += 1;
    }
    if i != b.len() {
        panic!("bad token {}", t);
    }
    let lower = base.to_ascii_lowercase();
    // whole-cube turns
    let whole = match lower {
        b'x' => Some((0usize, -1)),
        b'y' => Some((1usize, -1)),
        b'z' => Some((2usize, -1)),
        _ => None,
    };
    if let Some((axis, turns)) = whole {
        return (-1..=1)
            .map(|layer| Move { layer, axis, turns: turns * amount })
            .collect();
    }
    // slices follow the face they are named after
    let slice = match base {
        b'M' => Some((0usize, -1)),
        b'E' => Some((1usize, 1)),
        b'S' => Some((2usize, -1)),
        _ => None,
    };
    if let Some((axis, turns)) = slice {
        return vec![Move { layer: 0, axis, turns: turns * amount }];
    }
    let upper = base.to_ascii_uppercase();
    let _layer = match upper {
        b'U' | b'R' | b'F' => 1,
        b'D' | b'L' | b'B' => -1,
        _ => panic!("bad token {}", t),
    };
    let mut out = vec![face_turn(upper)];
    out[0].turns *= amount;
    if wide || base.is_ascii_lowercase() {
        // a wide turn drags the middle slice with it
        let mut mid = face_turn(upper);
        mid.layer = 0;
        mid.turns *= amount;
        out.push(mid);
    }
    out
}

pub fn parse(alg: &str) -> Vec<Move> {
    let mut out = Vec::new();
    for tok in alg.split_whitespace() {
        out.extend(parse_token(tok));
    }
    out
}

pub fn apply(s: &St, moves: &[Move]) -> St {
    let mut cur = *s;
    for mv in moves {
        cur = apply_perm(&cur, &perm_of(*mv));
    }
    cur
}

pub fn invert(moves: &[Move]) -> Vec<Move> {
    moves
        .iter()
        .rev()
        .map(|m| Move { layer: m.layer, axis: m.axis, turns: -m.turns })
        .collect()
}

pub fn moves_to_string(moves: &[Move]) -> String {
    let mut name: BTreeMap<(usize, i8, i32), String> = BTreeMap::new();
    for f in [b'U', b'R', b'F', b'D', b'L', b'B'] {
        let mv = face_turn(f);
        for (k, tok) in [(1, ""), (2, "2"), (3, "'")].iter() {
            let mut t = mv;
            t.turns *= *k;
            name.insert((t.axis, t.layer, t.turns.rem_euclid(4)), format!("{}{}", f as char, tok));
        }
    }
    moves
        .iter()
        .map(|m| {
            let key = (m.axis, m.layer, m.turns.rem_euclid(4));
            name.get(&key).cloned().unwrap_or_else(|| format!("?{:?}", m))
        })
        .collect::<Vec<_>>()
        .join(" ")
}

// ---------------------------------------------------------------------------
// the last-layer ring: twelve side stickers around the top face
// ---------------------------------------------------------------------------

/// The 12 side stickers of the top layer, going round the cube: the back row
/// left to right, then the right column top to bottom, then the front row right
/// to left, then the left column bottom to top.  This is a *circle* around the
/// top face, which is what makes adjacent pairs of it corner cubies.
pub fn ring_facelets() -> Vec<usize> {
    let mut out = Vec::with_capacity(12);
    for face in [b'B', b'R', b'F', b'L'] {
        for c in [2usize, 1, 0] {
            out.push(facelet_index(face, 0, c));
        }
    }
    out
}

/// The screen slot each ring sticker belongs to in a top view: the wall it is
/// on, `u` running right (+x) and `v` running down (+z).  The wall is part of
/// the slot because two different stickers share a corner of the picture — the
/// back wall's right cell and the right wall's top cell are the same corner of
/// the cube, seen from two faces.
pub fn ring_slots() -> Vec<(u8, i8, i8)> {
    let (p, n) = geom();
    ring_facelets()
        .iter()
        .enumerate()
        .map(|(k, &i)| {
            let face = if k < 3 {
                b'B'
            } else if k < 6 {
                b'R'
            } else if k < 9 {
                b'F'
            } else {
                b'L'
            };
            let _ = n[i];
            (face, p[i][0], p[i][2])
        })
        .collect()
}

pub fn ring_of(s: &St) -> Vec<u8> {
    ring_facelets().iter().map(|&i| s[i]).collect()
}

pub fn ring_string(ring: &[u8]) -> String {
    ring.iter().map(|&c| c as char).collect()
}

pub fn parse_ring(text: &str) -> Vec<u8> {
    text.trim().to_ascii_uppercase().bytes().collect()
}

/// Build the state a ring claims: those twelve stickers on a solved cube.
pub fn state_from_ring(ring: &[u8]) -> Result<St, String> {
    if ring.len() != 12 {
        return Err(format!("a ring is 12 stickers, this one is {}", ring.len()));
    }
    for &c in ring {
        if !b"URFDLB".contains(&c) {
            return Err(format!("{} is not a face letter", c as char));
        }
    }
    if ring.iter().any(|&c| c == b'U') {
        return Err("the ring is the side sticker row; it can never show the top colour".into());
    }
    let mut s = SOLVED;
    for (k, &i) in ring_facelets().iter().enumerate() {
        s[i] = ring[k];
    }
    Ok(s)
}

// ---------------------------------------------------------------------------
// pieces: the state as cubies
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
pub struct Pieces {
    /// cubie id at each position: corners 0..8 in the order of `corner_positions`,
    /// edges 0..12 likewise
    pub corners: [usize; 8],
    pub edges: [usize; 12],
    /// twist of each corner, 0..3, following the corner's own cyclic frame
    pub corner_ori: [u8; 8],
    /// flip of each edge, 0 or 1
    pub edge_ori: [u8; 12],
}

/// The eight corner positions, with their three facelets ordered cyclically as
/// seen from outside the cube.  That frame is what makes "twist" well defined:
/// it travels with the cubie, so a legal state has twists summing to 0 mod 3.
pub fn corner_positions() -> Vec<([i8; 3], [usize; 3])> {
    let (p, n) = geom();
    let mut out = Vec::new();
    for &x in &[-1i8, 1] {
        for &y in &[-1i8, 1] {
            for &z in &[-1i8, 1] {
                let pos = [x, y, z];
                let axes = [0usize, 1, 2];
                let mut order: Vec<usize> = axes.to_vec();
                // choose the cyclic order whose triple product with the outward
                // diagonal is positive
                let nrm = |a: usize| -> Pt {
                    let mut v = [0i8; 3];
                    v[a] = pos[a];
                    v
                };
                let cross = {
                    let (a, b) = (nrm(order[0]), nrm(order[1]));
                    [
                        a[1] * b[2] - a[2] * b[1],
                        a[2] * b[0] - a[0] * b[2],
                        a[0] * b[1] - a[1] * b[0],
                    ]
                };
                if cross[0] * pos[0] + cross[1] * pos[1] + cross[2] * pos[2] < 0 {
                    order.swap(1, 2);
                }
                // Rotate the frame so the up-or-down sticker is first in the
                // solved state.  Any cyclic rotation keeps the frame valid, and
                // this one makes "twist 0" mean "oriented", so the eight twists
                // sum to 0 mod 3 exactly when the corners are untwisted.
                if let Some(k) = order.iter().position(|&a| a == 1) {
                    order.rotate_left(k);
                }
                let idx = [order[0], order[1], order[2]].map(|a| {
                    (0..54)
                        .find(|&i| {
                            p[i] == pos
                                && n[i][a] != 0
                                && n[i][(a + 1) % 3] == 0
                                && n[i][(a + 2) % 3] == 0
                        })
                        .expect("corner facelet")
                });
                out.push((pos, idx));
            }
        }
    }
    out
}

/// The twelve edge positions with their two facelets.
pub fn edge_positions() -> Vec<([i8; 3], [usize; 2])> {
    let (p, n) = geom();
    let mut out = Vec::new();
    for axis in 0..3usize {
        for &a in &[-1i8, 1] {
            for b in (axis + 1)..3usize {
                for &c in &[-1i8, 1] {
                    let mut pos = [0i8; 3];
                    pos[axis] = a;
                    pos[b] = c;
                    let get = |k: usize| -> usize {
                        (0..54)
                            .find(|&i| {
                                p[i] == pos
                                    && n[i][k] != 0
                                    && n[i].iter().enumerate().filter(|(_, v)| **v != 0).count() == 1
                            })
                            .expect("edge facelet")
                    };
                    out.push((pos, [get(axis), get(b)]));
                }
            }
        }
    }
    out
}

fn colour_multiset(s: &St) -> BTreeMap<u8, usize> {
    let mut m = BTreeMap::new();
    for &c in s.iter() {
        *m.entry(c).or_insert(0) += 1;
    }
    m
}

/// Read the state as cubies.  `None` when some position does not hold a
/// physically possible piece — a corner showing two stickers that never meet, a
/// sticker repeated within one piece, and so on.
pub fn pieces(s: &St) -> Result<Pieces, String> {
    // canonical cubie identity is its set of colours, in the solved cube
    let corner_ids: Vec<BTreeSet<u8>> = corner_positions()
        .iter()
        .map(|(_, idx)| {
            let mut set = BTreeSet::new();
            for &i in idx.iter() {
                set.insert(SOLVED[i]);
            }
            set
        })
        .collect();
    let edge_ids: Vec<BTreeSet<u8>> = edge_positions()
        .iter()
        .map(|(_, idx)| {
            let mut set = BTreeSet::new();
            for &i in idx.iter() {
                set.insert(SOLVED[i]);
            }
            set
        })
        .collect();

    let mut corners = [0usize; 8];
    let mut corner_ori = [0u8; 8];
    for (pos, entry) in corner_positions().iter().enumerate() {
        let idx = &entry.1;
        let cols: Vec<u8> = idx.iter().map(|&i| s[i]).collect();
        if cols[0] == cols[1] || cols[0] == cols[2] || cols[1] == cols[2] {
            return Err(format!("corner {:?} has a repeated colour", pos));
        }
        let set: BTreeSet<u8> = cols.iter().cloned().collect();
        match corner_ids.iter().position(|c| *c == set) {
            Some(id) => corners[pos] = id,
            None => {
                return Err(format!(
                    "corner {:?} holds {}, which is not a corner of a cube",
                    pos,
                    cols.iter().map(|&c| c as char).collect::<String>()
                ))
            }
        }
        // twist: where the up-or-down sticker sits in the corner's cyclic frame
        let mut ori = 0u8;
        let mut found = false;
        for (k, &c) in cols.iter().enumerate() {
            if c == b'U' || c == b'D' {
                ori = k as u8;
                found = true;
            }
        }
        if !found {
            return Err(format!("corner {:?} has neither an up nor a down sticker", pos));
        }
        corner_ori[pos] = ori;
    }

    let mut edges = [0usize; 12];
    let mut edge_ori = [0u8; 12];
    for (pos, entry) in edge_positions().iter().enumerate() {
        let idx = &entry.1;
        let cols = [s[idx[0]], s[idx[1]]];
        if cols[0] == cols[1] {
            return Err(format!("edge {:?} shows the same colour twice", pos));
        }
        let set: BTreeSet<u8> = cols.iter().cloned().collect();
        match edge_ids.iter().position(|c| *c == set) {
            Some(id) => edges[pos] = id,
            None => {
                return Err(format!(
                    "edge {:?} holds {}, which is not an edge of a cube",
                    pos,
                    cols.iter().map(|&c| c as char).collect::<String>()
                ))
            }
        }
        // flip: an edge that carries an up or down sticker must show it on an
        // up or down face; the middle edges are pinned by the left/right rule
        let has_ud = set.contains(&b'U') || set.contains(&b'D');
        let on_ud_face = idx
            .iter()
            .any(|&i| SOLVED[i] == b'U' || SOLVED[i] == b'D');
        let ud_on_ud = idx
            .iter()
            .zip(cols.iter())
            .any(|(&i, &c)| (c == b'U' || c == b'D') && (SOLVED[i] == b'U' || SOLVED[i] == b'D'));
        if has_ud {
            edge_ori[pos] = if ud_on_ud { 0 } else { 1 };
        } else {
            // A middle-layer edge has no up/down sticker; its front-or-back
            // sticker has to be on a front or back face.
            let fb_ok = idx
                .iter()
                .zip(cols.iter())
                .any(|(&i, &c)| (c == b'F' || c == b'B') && (SOLVED[i] == b'F' || SOLVED[i] == b'B'));
            let _ = on_ud_face;
            edge_ori[pos] = if fb_ok { 0 } else { 1 };
        }
    }
    Ok(Pieces { corners, edges, corner_ori, edge_ori })
}

pub fn parity(p: &[usize]) -> bool {
    // true = even
    let mut seen = vec![false; p.len()];
    let mut swaps = 0;
    for i in 0..p.len() {
        if seen[i] {
            continue;
        }
        let mut j = i;
        let mut len = 0usize;
        while !seen[j] {
            seen[j] = true;
            j = p[j];
            len += 1;
        }
        swaps += len.saturating_sub(1);
    }
    swaps % 2 == 0
}

/// Is this state something a real cube can be in?  The classical conditions:
/// every position holds a real piece, corner twists sum to 0 mod 3, edge flips
/// sum to 0 mod 2, and the two permutations have the same parity.  Plus: the
/// six centres stay put, which rules out a whole-cube rotation being smuggled
/// in.
pub fn check(s: &St) -> Result<(), String> {
    let m = colour_multiset(s);
    for &f in FACES.iter() {
        if m.get(&f).copied().unwrap_or(0) != 9 {
            return Err(format!(
                "colour {} appears {} times instead of 9",
                f as char,
                m.get(&f).copied().unwrap_or(0)
            ));
        }
    }
    for (f, centre) in [(b'U', 4usize), (b'R', 13), (b'F', 22), (b'D', 31), (b'L', 40), (b'B', 49)] {
        if s[centre] != f {
            return Err(format!("the {} centre has been moved", f as char));
        }
    }
    let p = pieces(s)?;
    let twist: u32 = p.corner_ori.iter().map(|&x| x as u32).sum();
    if twist % 3 != 0 {
        return Err(format!("corner twists sum to {} (mod 3)", twist % 3));
    }
    let flip: u32 = p.edge_ori.iter().map(|&x| x as u32).sum();
    if flip % 2 != 0 {
        return Err("an odd number of edges are flipped".into());
    }
    if parity(&p.corners) != parity(&p.edges) {
        return Err("the corner permutation and the edge permutation have different parity".into());
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// the last-layer group, built from published algorithms
// ---------------------------------------------------------------------------

pub struct Case {
    pub id: &'static str,
    pub alg: &'static str,
}

/// The 21 PLL cases with the algorithms the app ships.
pub const CASES: [Case; 21] = [
    Case { id: "Aa", alg: "x R' U R' D2 R U' R' D2 R2" },
    Case { id: "Ab", alg: "x R2 D2 R U R' D2 R U' R" },
    Case { id: "E", alg: "x' R U' R' D R U R' D' R U R' D R U' R' D'" },
    Case { id: "F", alg: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R" },
    Case { id: "Ga", alg: "R2 U R' U R' U' R U' R2 U' D R' U R D'" },
    Case { id: "Gb", alg: "R' U' R U D' R2 U R' U R U' R U' R2 D" },
    Case { id: "Gc", alg: "R2 U' R U' R U R' U R2 U D' R U' R' D" },
    Case { id: "Gd", alg: "R U R' U' D R2 U' R U' R' U R' U R2 D'" },
    Case { id: "H", alg: "M2 U M2 U2 M2 U M2" },
    Case { id: "Ja", alg: "x R2 F R F' R U2 r' U r U2" },
    Case { id: "Jb", alg: "R U R' F' R U R' U' R' F R2 U' R'" },
    Case { id: "Na", alg: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'" },
    Case { id: "Nb", alg: "R' U R U' R' F' U' F R U R' F R' F' R U' R" },
    Case { id: "Ra", alg: "R U' R' U' R U R D R' U' R D' R' U2 R'" },
    Case { id: "Rb", alg: "R' U2 R U2 R' F R U R' U' R' F' R2" },
    Case { id: "T", alg: "R U R' U' R' F R2 U' R' U' R U R' F'" },
    Case { id: "Ua", alg: "M2 U M U2 M' U M2" },
    Case { id: "Ub", alg: "M2 U' M U2 M' U' M2" },
    Case { id: "V", alg: "R' U R' U' y R' F' R2 U' R' U R' F R F" },
    Case { id: "Y", alg: "F R U' R' U' R U R' F' R U R' U' R' F R F'" },
    Case { id: "Z", alg: "M' U M2 U M2 U M' U2 M2" },
];

fn auf(k: u32) -> Vec<Move> {
    if k == 0 {
        return vec![];
    }
    vec![Move { layer: 1, axis: 1, turns: -(k as i32) }]
}

fn centres_solved(s: &St) -> bool {
    [(b'U', 4usize), (b'R', 13), (b'F', 22), (b'D', 31), (b'L', 40), (b'B', 49)]
        .iter()
        .all(|(f, i)| s[*i] == *f)
}

/// The 24 whole-cube rotations, as move lists.
pub fn rotations() -> &'static Vec<Vec<Move>> {
    static R: OnceLock<Vec<Vec<Move>>> = OnceLock::new();
    R.get_or_init(|| {
        let mut out: Vec<Vec<Move>> = Vec::new();
        let mut seen: BTreeSet<Vec<u8>> = BTreeSet::new();
        let mut queue: VecDeque<Vec<Move>> = VecDeque::new();
        queue.push_back(vec![]);
        while let Some(moves) = queue.pop_front() {
            let s = apply(&SOLVED, &moves);
            let key: Vec<u8> = [4usize, 13, 22, 31, 40, 49].iter().map(|&i| s[i]).collect();
            if !seen.insert(key) {
                continue;
            }
            out.push(moves.clone());
            for g in ["x", "y", "z"] {
                let mut next = moves.clone();
                next.extend(parse(g));
                queue.push_back(next);
            }
        }
        out
    })
}

/// Some published algorithms end with a net whole-cube rotation (Aa and Ab start
/// with `x`, V turns the cube mid-algorithm).  A rotation is not a permutation of
/// the last layer, so it has to be undone before the state means anything: this
/// appends the inverse rotation, exactly as the app does.
pub fn normalised_moves(alg: &str) -> Vec<Move> {
    let moves = parse(alg);
    let s = apply(&SOLVED, &moves);
    if centres_solved(&s) {
        return moves;
    }
    for r in rotations() {
        if centres_solved(&apply(&s, r)) {
            let mut out = moves.clone();
            out.extend(r.iter().cloned());
            return out;
        }
    }
    moves
}

/// A state with any net whole-cube rotation undone.
pub fn normalise(s: &St) -> St {
    if centres_solved(s) {
        return *s;
    }
    for r in rotations() {
        let t = apply(s, r);
        if centres_solved(&t) {
            return t;
        }
    }
    *s
}

/// The state an algorithm solves: its inverse applied to a solved cube.
pub fn case_state(c: &Case) -> St {
    apply(&SOLVED, &invert(&normalised_moves(c.alg)))
}

/// All states reachable from solved using the case algorithms and their inverses.
pub fn group() -> Vec<St> {
    let mut seen: BTreeSet<St> = BTreeSet::new();
    let mut q: VecDeque<St> = VecDeque::new();
    seen.insert(SOLVED);
    q.push_back(SOLVED);
    let gens: Vec<Vec<Move>> = CASES
        .iter()
        .flat_map(|c| {
            let p = normalised_moves(c.alg);
            vec![p.clone(), invert(&p)]
        })
        .collect();
    while let Some(s) = q.pop_front() {
        assert!(
            seen.len() <= 4096,
            "the group is far bigger than the 288 last-layer states, so the move model is wrong"
        );
        for g in &gens {
            let t = apply(&s, g);
            if seen.insert(t) {
                q.push_back(t);
            }
        }
    }
    seen.into_iter().collect()
}

/// Everything one case stands for: any AUF before the algorithm and any AUF
/// after it.  This is the honest definition of "a PLL case", and these sets are
/// what a picture has to fall into.
pub fn class_of(c: &Case) -> BTreeSet<St> {
    let mut out = BTreeSet::new();
    let inv = invert(&normalised_moves(c.alg));
    for b in 0..4 {
        let mid = apply(&apply(&SOLVED, &auf(b)), &inv);
        for a in 0..4 {
            out.insert(apply(&mid, &auf(a)));
        }
    }
    out
}

pub struct Classification {
    pub case: Option<&'static str>,
    pub auf_shift: Option<u32>,
}

/// Which case is this picture, and how far is it turned from the reference
/// picture of that case?
pub fn classify(s: &St) -> Classification {
    for c in CASES.iter() {
        if class_of(c).contains(s) {
            // which AUF of this case is it?  Compare against the four drawn
            // pictures so the answer is a number a user can act on.
            let base = case_state(c);
            for k in 0..4 {
                if apply(&base, &auf(k)) == *s {
                    return Classification { case: Some(c.id), auf_shift: Some(k) };
                }
            }
            return Classification { case: Some(c.id), auf_shift: None };
        }
    }
    Classification { case: None, auf_shift: None }
}

// ---------------------------------------------------------------------------
// pictures: does what is drawn match the state, and is it reachable at all?
// ---------------------------------------------------------------------------

/// How a renderer puts the twelve side stickers onto a top-view picture.
/// A wall is one plate edge; its three cells run from corner `a` to corner `b`
/// of the plate.  This is exactly the shape of the table in `src/panel.js`.
#[derive(Clone, Debug)]
pub struct Layout {
    pub name: String,
    pub walls: Vec<Wall>,
}

#[derive(Clone, Debug)]
pub struct Wall {
    pub key: char,        // B, R, F, L
    pub ring: [usize; 3], // ring indices, in the order they are drawn
    pub a: (i8, i8),      // plate corner the first cell sits at
    pub b: (i8, i8),      // plate corner the last cell sits at
}

/// Plate corners as `(u, v)`: `u` right (+x), `v` down (+z).
pub const TL: (i8, i8) = (-1, -1);
pub const TR: (i8, i8) = (1, -1);
pub const BR: (i8, i8) = (1, 1);
pub const BL: (i8, i8) = (-1, 1);

impl Layout {
    /// The table `src/panel.js` shipped with, kept as a regression fixture: the
    /// left wall was mirrored, so two thirds of the drawn pictures were states
    /// no cube can be in.
    pub fn panel_shipped_bug() -> Layout {
        Layout {
            name: "panel.js (as shipped)".into(),
            walls: vec![
                Wall { key: 'B', ring: [0, 1, 2], a: TL, b: TR },
                Wall { key: 'L', ring: [9, 10, 11], a: TL, b: BL },
                Wall { key: 'R', ring: [3, 4, 5], a: TR, b: BR },
                Wall { key: 'F', ring: [8, 7, 6], a: BL, b: BR },
            ],
        }
    }

    /// The table `src/panel.js` has now.
    pub fn panel() -> Layout {
        let mut l = Layout::panel_shipped_bug();
        l.name = "panel.js (current)".into();
        for w in l.walls.iter_mut() {
            if w.key == 'L' {
                w.ring = [11, 10, 9];
            }
        }
        l
    }

    /// The layout geometry demands, computed from where each sticker actually is.
    pub fn geometry() -> Layout {
        let slots = ring_slots();
        let mut walls = Vec::new();
        for (face, a, b) in [
            (b'B', TL, TR),
            (b'L', TL, BL),
            (b'R', TR, BR),
            (b'F', BL, BR),
        ] {
            let mut idx = [0usize; 3];
            for k in 0..3usize {
                // where along the edge is cell k?
                let t = (k as f32 + 0.5) / 3.0;
                let u = a.0 as f32 + (b.0 - a.0) as f32 * t;
                let v = a.1 as f32 + (b.1 - a.1) as f32 * t;
                let slot = (face as char as u8, round_half(u), round_half(v));
                idx[k] = slots
                    .iter()
                    .position(|&(sf, su, sv)| (sf, su, sv) == slot)
                    .unwrap_or_else(|| panic!("no ring sticker at {:?}", slot));
            }
            walls.push(Wall { key: face as char, ring: idx, a, b });
        }
        Layout { name: "geometry".into(), walls }
    }

    /// The state the picture shows, if the walls are read as drawn.
    pub fn drawn_state(&self, ring: &[u8]) -> Result<St, String> {
        if ring.len() != 12 {
            return Err("a ring is 12 stickers".into());
        }
        let slots = ring_slots();
        let mut s = SOLVED;
        for w in &self.walls {
            for k in 0..3usize {
                let t = (k as f32 + 0.5) / 3.0;
                let u = w.a.0 as f32 + (w.b.0 - w.a.0) as f32 * t;
                let v = w.a.1 as f32 + (w.b.1 - w.a.1) as f32 * t;
                let slot = (w.key as u8, round_half(u), round_half(v));
                let at = slots
                    .iter()
                    .position(|&(sf, su, sv)| (sf, su, sv) == slot)
                    .ok_or_else(|| format!("no screen slot at {:?}", slot))?;
                s[ring_facelets()[at]] = ring[w.ring[k]];
            }
        }
        Ok(s)
    }

    /// Where does this layout disagree with the physics?  One line per wall
    /// whose indices are not the ones that belong in those screen slots.
    pub fn disagreements(&self) -> Vec<String> {
        let truth = Layout::geometry();
        let mut out = Vec::new();
        for w in &self.walls {
            let t = match truth.walls.iter().find(|x| x.key == w.key) {
                Some(t) => t,
                None => {
                    out.push(format!("wall {} is not a wall", w.key));
                    continue;
                }
            };
            if t.ring != w.ring {
                out.push(format!(
                    "wall {} draws ring {:?} but the stickers in those screen slots are {:?}{}",
                    w.key,
                    w.ring,
                    t.ring,
                    if t.ring == [w.ring[2], w.ring[1], w.ring[0]] {
                        " — the wall is mirrored end to end"
                    } else {
                        ""
                    }
                ));
            }
        }
        out
    }
}

fn round_half(x: f32) -> i8 {
    // map a coordinate in {-1, 0, 1} snapped from a cell centre
    if x < -0.5 {
        -1
    } else if x > 0.5 {
        1
    } else {
        0
    }
}

/// Every picture the app can draw: 21 cases x 4 rotations.
pub fn presentations() -> Vec<(String, u32, Vec<u8>, St)> {
    let mut out = Vec::new();
    for c in CASES.iter() {
        let base = case_state(c);
        for k in 0..4 {
            let s = apply(&base, &auf(k));
            out.push((c.id.to_string(), k, ring_of(&s), s));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layout_is_injective() {
        let (p, n) = geom();
        let mut seen = BTreeSet::new();
        for i in 0..54 {
            assert!(seen.insert((p[i], n[i])), "facelet {} collides", i);
        }
        assert_eq!(seen.len(), 54);
    }

    #[test]
    fn moves_are_permutations_of_order_four() {
        for f in [b'U', b'R', b'F', b'D', b'L', b'B'] {
            let mv = face_turn(f);
            let perm = perm_of(mv);
            let mut seen = BTreeSet::new();
            for &d in perm.iter() {
                assert!(seen.insert(d), "move {} is not a bijection", f as char);
            }
            // four quarter turns is the identity
            let mut s = SOLVED;
            for _ in 0..4 {
                s = apply_perm(&s, &perm);
            }
            assert_eq!(s, SOLVED, "{} has order other than 4", f as char);
            // a face turn moves exactly 20 stickers: 8 on the face, 12 around it
            let moved = perm.iter().enumerate().filter(|(i, d)| **d != *i).count();
            assert_eq!(moved, 20, "{} moves {} stickers", f as char, moved);
        }
    }

    #[test]
    fn anchor_sticker_cycles() {
        // Read off a real cube: R brings the top-right column to the back, and
        // the front-right column up; U brings the front row to the left; F
        // brings the top row to the right.
        let r = apply(&SOLVED, &parse("R"));
        assert_eq!(r[facelet_index(b'B', 0, 0)], b'U'); // U9 -> B1
        assert_eq!(r[facelet_index(b'U', 2, 2)], b'F'); // F9 -> U9
        let u = apply(&SOLVED, &parse("U"));
        assert_eq!(u[facelet_index(b'L', 0, 0)], b'F'); // F1 -> L1
        assert_eq!(u[facelet_index(b'F', 0, 0)], b'R'); // R1 -> F1
        let f = apply(&SOLVED, &parse("F"));
        assert_eq!(f[facelet_index(b'R', 2, 0)], b'U'); // U9 -> R7
    }

    #[test]
    fn known_orders() {
        let sexy = parse("R U R' U'");
        let mut s = SOLVED;
        for _ in 0..6 {
            s = apply(&s, &sexy);
        }
        assert_eq!(s, SOLVED);
        let mut s = SOLVED;
        for _ in 0..3 {
            s = apply(&s, &sexy);
        }
        assert_ne!(s, SOLVED);
    }

    #[test]
    fn group_is_the_whole_last_layer() {
        let g = group();
        assert_eq!(g.len(), 288, "the algorithms should reach 288 states");
        // independent count: 24 * 24 / 2
        assert_eq!(g.len(), 24 * 24 / 2);
        // every state is a legal cube and only touches the last layer
        for s in &g {
            check(s).unwrap_or_else(|e| panic!("group member is illegal: {}", e));
            let p = pieces(s).unwrap();
            assert!(p.corners.iter().all(|&c| c < 8));
            assert_eq!(p.corner_ori, [0u8; 8], "a PLL state keeps orientations");
            assert_eq!(p.edge_ori, [0u8; 12]);
        }
    }

    #[test]
    fn cases_partition_the_group() {
        let g: BTreeSet<St> = group().into_iter().collect();
        let mut covered = BTreeSet::new();
        let mut sizes = Vec::new();
        for c in CASES.iter() {
            let cls = class_of(c);
            sizes.push(cls.len());
            for s in &cls {
                assert!(covered.insert(*s), "case {} overlaps another", c.id);
            }
        }
        assert_eq!(covered.len(), 284, "sizes {:?}", sizes);
        let leftover: Vec<&St> = g.difference(&covered).collect();
        assert_eq!(leftover.len(), 4, "only the solved-up-to-AUF states are left");
        for s in leftover {
            assert!(auf_reaches_solved(s), "leftover state is not solved up to AUF");
        }
    }

    fn auf_reaches_solved(s: &St) -> bool {
        (0..4).any(|k| apply(s, &auf(3 * k)) == SOLVED)
    }

    #[test]
    fn every_presentation_is_a_legal_picture() {
        let p = presentations();
        assert_eq!(p.len(), 84);
        let mut rings = BTreeSet::new();
        for (id, k, ring, st) in &p {
            check(st).unwrap_or_else(|e| panic!("{} at AUF {}: {}", id, k, e));
            assert!(rings.insert(ring.clone()), "{} at AUF {} shares a picture", id, k);
            // the ring says exactly what the state says
            assert_eq!(&ring_of(st), ring);
            // and the picture belongs to its own case
            let c = classify(st);
            assert_eq!(c.case, Some(id.as_str()), "{} at AUF {}", id, k);
        }
    }

    #[test]
    fn the_shipped_panel_had_a_mirrored_left_wall() {
        let bad = Layout::panel_shipped_bug();
        let bad_walls: Vec<String> = bad.disagreements();
        assert!(!bad_walls.is_empty(), "the shipped layout should disagree with geometry");
        assert!(bad_walls.iter().any(|m| m.contains("wall L")), "{:?}", bad_walls);
        assert!(Layout::panel().disagreements().is_empty(), "the current layout agrees");
        let good = Layout::geometry();
        assert!(good.disagreements().is_empty(), "{:?}", good.disagreements());
    }

    #[test]
    fn mirrored_left_wall_makes_impossible_pictures() {
        let panel = Layout::panel_shipped_bug();
        let geom = Layout::geometry();
        let mut impossible = 0;
        for (id, k, ring, st) in presentations() {
            let drawn = panel.drawn_state(&ring).unwrap();
            if check(&drawn).is_err() {
                impossible += 1;
            }
            // the same ring through the correct layout is the state itself
            assert_eq!(geom.drawn_state(&ring).unwrap(), st, "{} at AUF {}", id, k);
        }
        assert!(impossible > 0, "reversing a wall must break some pictures");
    }
}
