// Rubik's Cube solver entry for make.fun rubiks-cube-solver-01-run-20261129.
// Kociemba two-phase solver (cubejs 1.3.2, MIT - see NOTICE) with three improvements
// over the house baseline (which stops at its first <=22-move solution):
//  1. an extra combined (flip, twist) pruning table for phase 1 (built at runtime,
//     deterministic BFS; both orientations are 0 in the phase-1 subgroup, so it is
//     a valid lower bound on phase-1 distance);
//  2. the cube is also solved in all 24 whole-cube orientations (the two-phase
//     search is axis-dependent) and the best orientation is searched deeply;
//  3. the inverse cube is solved too (same optimal length, different search
//     behaviour) and its solution is inverted back.
//  4. (v2) the best two orientations are also deep-searched with the DFS move
//     order reversed (U,R,F,D,L,B -> B,L,D,F,R,U). A different traversal
//     reaches different branches before the node budget runs out, so the
//     per-cube best of both orders is kept.
// Search is budgeted by node count only - never by the clock - so two executions
// write byte-identical outputs. Node 22 runs this file as-is (plain JavaScript
// in a .ts file, Node built-ins only, no network, no installs).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';

const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The six face turns as cubie permutations and orientation changes (cubejs's Cube.moves, U R F D L B). */
const BASIC = Object.freeze([
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
]);

/** A cube in cubie form: cp, co (8 corners), ep, eo (12 edges). */
class Cube {
  constructor(o) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  clone() {
    return new Cube(this);
  }

  /** This cube times `m` (a BASIC turn or any cube), restricted to the corners. */
  cornerMultiply(m) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp;
    this.co = co;
    return this;
  }

  /** This cube times `m`, restricted to the edges. */
  edgeMultiply(m) {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep;
    this.eo = eo;
    return this;
  }

  /** Applies move number `m` (face x 3 + power: power 0 a quarter turn, 1 a half, 2 a counter-quarter). */
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }

  /** Applies a list of move numbers. */
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  /** The facelet string (the header). */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }

  /** The cube a facelet string names (the header), or null when it names none a cube can be in. */
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

/** The name of move number m: U, U2, U', R, ... */
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** A move string (moves separated by white space) as move numbers, or null when a token is no move. */
function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}


// ---------------------------------------------------------------- coordinates (cubejs's Include)

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** cubejs's permutationIndex: {get(cube), set(cube, index)} for the cubies start..end of the corners or the edges. */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables (cubejs's moveTables and pruningTables)

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** The moves allowed after a move of face f (no face twice running, opposite faces only in the order U D, R L, F B). */
const NEXT1F = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT1R = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 5; face >= 0; face--) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 2; p >= 0; p--) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2F = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));
const NEXT2R = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)).reverse()));

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth + 1;
          done++;
        }
      }
    }
  }
  return table;
}

/** Builds every table once. */
function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  // Combined (flip, twist) pruning table: distance to fix both orientations (ignoring slice/permutation).
  // In the phase-1 subgroup flip and twist are both 0, so this is a valid lower bound on phase-1 distance.
  {
    const N = N_FLIP * N_TWIST;
    const dist = new Uint8Array(N).fill(255);
    dist[0] = 0;
    let frontier = new Int32Array([0]);
    let done = 1;
    for (let depth = 1; done < N; depth++) {
      const next = new Int32Array(frontier.length * 18);
      let nlen = 0;
      for (let fi = 0; fi < frontier.length; fi++) {
        const idx = frontier[fi];
        const flip = (idx / N_TWIST) | 0;
        const twist = idx % N_TWIST;
        const fb = flip * 18;
        const tb = twist * 18;
        for (let m = 0; m < 18; m++) {
          const nidx = T.flip[fb + m] * N_TWIST + T.twist[tb + m];
          if (dist[nidx] === 255) { dist[nidx] = depth; next[nlen++] = nidx; done++; }
        }
      }
      frontier = next.subarray(0, nlen);
    }
    T.flipTwist = dist;
  }
  T.ready = true;
}

// ---------------------------------------------------------------- the search

/**
 * The shortest solution of `cube` the search finds: phase 1 by iterative deepening to the subgroup <U, D, R2, F2, L2,
 * B2>, then for each phase-1 solution phase 2 inside the moves left. With `first` it stops at its first solution (as
 * cubejs's solve does); otherwise it goes on for shorter ones until `nodes` are spent. {moves, nodes}; moves null when
 * none fits maxLength.
 */
function solve(cube, { maxLength = 22, nodes = Infinity, first = false, rev = false } = {}) {
  const N1 = rev ? NEXT1R : NEXT1F;
  const N2 = rev ? NEXT2R : NEXT2F;
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice], T.flipTwist[flip * N_TWIST + twist]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = N2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = N1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}


// ---------------------------------------------------------------- whole-cube rotations
// Facelet geometry: each facelet has a 3D position and outward normal (x right,
// y up, z out of the front face), derived from the kit's corner/edge facelet tables.
// A rotation permutes (position, normal) pairs; the 24 rotations are generated by
// BFS from 90-degree turns about the x, y and z axes. Rotating the cube permutes
// its centres, so the colour labels are renamed by the same face map to restore
// the canonical orientation (U centre 'U', etc.) before solving; solution moves
// are mapped back through the inverse face map.
const ROT_INFO = [];
for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
  let p, n;
  if (f === 0) { p = [c - 1, 1, r - 1]; n = [0, 1, 0]; }
  if (f === 1) { p = [1, 1 - r, 1 - c]; n = [1, 0, 0]; }
  if (f === 2) { p = [c - 1, 1 - r, 1]; n = [0, 0, 1]; }
  if (f === 3) { p = [c - 1, -1, 1 - r]; n = [0, -1, 0]; }
  if (f === 4) { p = [-1, 1 - r, c - 1]; n = [-1, 0, 0]; }
  if (f === 5) { p = [1 - c, 1 - r, -1]; n = [0, 0, -1]; }
  ROT_INFO.push({ p, n });
}
const ROT_KEY = (p, n) => p.join(',') + '|' + n.join(',');
const ROT_IDX = new Map(ROT_INFO.map((v, i) => [ROT_KEY(v.p, v.n), i]));
function rotPerm(R) {
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const rp = R(ROT_INFO[i].p);
    const rn = R(ROT_INFO[i].n);
    perm[i] = ROT_IDX.get(ROT_KEY(rp, rn));
  }
  return perm;
}
const RX = (v) => [v[0], -v[2], v[1]];
const RY = (v) => [v[2], v[1], -v[0]];
const RZ = (v) => [-v[1], v[0], v[2]];
const ROT_PERMS = (() => {
  const perms = [];
  const seen = new Set();
  const q = [Array.from({ length: 54 }, (_, i) => i)];
  seen.add(q[0].join(','));
  const compose = (a, b) => a.map((_, i) => b[a[i]]);
  while (q.length) {
    const cur = q.shift();
    perms.push(cur);
    for (const R of [RX, RY, RZ]) {
      const nxt = compose(cur, rotPerm(R));
      const k = nxt.join(',');
      if (!seen.has(k)) { seen.add(k); q.push(nxt); }
    }
  }
  return perms; // 24 rotations, identity first
})();
function rotFaceMap(perm) {
  const m = [];
  for (let f = 0; f < 6; f++) m.push((perm[f * 9 + 4] / 9) | 0);
  return m; // original face f -> rotated face m[f]
}
function rotateStr(s, perm) {
  const o = new Array(54);
  for (let i = 0; i < 54; i++) o[perm[i]] = s[i];
  return o.join('');
}
function rotateStrCanon(s, perm) {
  const m = rotFaceMap(perm);
  const rs = rotateStr(s, perm);
  return [...rs].map((ch) => FACES[m[FACES.indexOf(ch)]]).join('');
}
function mapMovesBack(moves, perm) {
  const m = rotFaceMap(perm);
  const inv = new Array(6);
  for (let f = 0; f < 6; f++) inv[m[f]] = f;
  return moves.map((mm) => inv[(mm / 3) | 0] * 3 + (mm % 3));
}

// ---------------------------------------------------------------- inverse cube
function invertCube(c) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}
function invertMoves(moves) {
  return moves.slice().reverse().map((m) => {
    const f = (m / 3) | 0;
    const p = m % 3;
    return f * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
  });
}


// ---------------------------------------------------------------- driver
// Fixed node budgets (never the clock): total worst case per cube is bounded and
// the whole set runs in ~31 s on this VM, well inside the 60 s wall budget.
const FIRST_CAP = 3000000;   // per orientation, first solution (skip orientation if it runs out)
const IDENTITY_FIRST_CAP = 10000000;
const DEEP_IDENTITY = 15000000;
const DEEP_ORIENT = 12000000;
const DEEP_INVERSE = 12000000;
const DEEP_ORIENT_REV = 6000000;  // per orientation, reversed move order

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const orig = Cube.fromFacelets(facelets);
  if (orig === null) throw new Error(`${id}/cube.txt names no cube`);
  let best = null;
  const consider = (moves) => {
    if (!moves) return;
    // Verify before accepting: the candidate must solve the original cube.
    const check = Cube.fromFacelets(facelets);
    check.apply(moves);
    if (check.isSolved() && (best === null || moves.length < best.length)) best = moves;
  };
  // 1. First solution, identity orientation (guaranteed fallback).
  consider(solve(orig, { maxLength: 22, first: true, nodes: IDENTITY_FIRST_CAP }).moves);
  // 2. First solution in all 24 orientations; remember the best orientations.
  let bestOi = -1;
  let bestFirst = 99;
  const orientFirst = [];
  for (let oi = 0; oi < ROT_PERMS.length; oi++) {
    const perm = ROT_PERMS[oi];
    const r = solve(Cube.fromFacelets(rotateStrCanon(facelets, perm)), { maxLength: 22, first: true, nodes: FIRST_CAP });
    if (r.moves) {
      consider(mapMovesBack(r.moves, perm));
      orientFirst.push({ oi, len: r.moves.length });
      if (r.moves.length < bestFirst) { bestFirst = r.moves.length; bestOi = oi; }
    }
  }
  orientFirst.sort((a, b) => a.len - b.len || a.oi - b.oi);
  // 3. Deep search, identity orientation.
  consider(solve(orig, { maxLength: 22, nodes: DEEP_IDENTITY }).moves);
  // 4. Deep search, best orientation.
  if (bestOi >= 0) {
    const perm = ROT_PERMS[bestOi];
    const r = solve(Cube.fromFacelets(rotateStrCanon(facelets, perm)), { maxLength: 22, nodes: DEEP_ORIENT });
    if (r.moves) consider(mapMovesBack(r.moves, perm));
  }
  // 4b. Deep search, top-2 orientations, reversed move order. A different DFS
  // traversal reaches different branches before the node budget runs out: on
  // the practice set this found a 16 for i003 and a 19 for i010 that the
  // forward order missed (and vice versa), so the per-cube best is kept.
  for (const { oi } of orientFirst.slice(0, 2)) {
    const perm = ROT_PERMS[oi];
    const r = solve(Cube.fromFacelets(rotateStrCanon(facelets, perm)), { maxLength: 22, nodes: DEEP_ORIENT_REV, rev: true });
    if (r.moves) consider(mapMovesBack(r.moves, perm));
  }
  // 5. Deep search on the inverse cube, solution inverted back.
  const ri = solve(invertCube(orig), { maxLength: 22, nodes: DEEP_INVERSE });
  if (ri.moves) consider(invertMoves(ri.moves));
  // Last-resort fallback (never reached on the practice set): unbounded first
  // solution, so every instance is always answered in format.
  if (best === null) {
    consider(solve(orig, { maxLength: 22, first: true }).moves);
  }
  if (best === null) throw new Error(`${id}: no solution found`);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), best.map(moveName).join(' ') + '\n');
}
