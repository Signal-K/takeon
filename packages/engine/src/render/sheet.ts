/**
 * Sprite sheets.
 *
 * A sheet is a grid of cells baked once, then drawn with `drawImage`. Every
 * cell shares one art space, so a module's frames always line up: spin a
 * wheel and the tyre, tread and hub move together; change a crate count and
 * the crates stack in the same deck plane.
 *
 * Sheets are built on first use, because a sheet needs a canvas and the
 * engine also runs headless (tests, SSR). When no canvas exists, `draw`
 * returns false and the caller simply shows nothing.
 */

export type SheetCanvas = HTMLCanvasElement | OffscreenCanvas;

export interface SheetBounds {
  /** Art-space x of the cell's top-left. */
  x: number;
  /** Art-space y of the cell's top-left. */
  y: number;
  w: number;
  h: number;
}

export type CellPainter = (ctx: CanvasRenderingContext2D) => void;

interface Cell {
  col: number;
  row: number;
  paint: CellPainter;
}

/** Make a drawing canvas, or null when the host has none. */
export function createCanvas(w: number, h: number): SheetCanvas | null {
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
  } catch {
    // No DOM: try the worker constructor below.
  }
  try {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  } catch {
    // Headless host.
  }
  return null;
}

export class SpriteSheet {
  readonly id: string;
  /** Art-space rectangle every cell covers. Also the draw origin. */
  readonly bounds: SheetBounds;
  /** Sheet pixels per art unit. */
  readonly density: number;
  readonly cols: number;
  private readonly cellW: number;
  private readonly cellH: number;
  private readonly cells = new Map<string, Cell>();
  private canvas: SheetCanvas | null = null;
  private tried = false;

  constructor(id: string, bounds: SheetBounds, density = 12, cols = 8) {
    this.id = id;
    this.bounds = { ...bounds };
    this.density = density;
    this.cols = Math.max(1, cols);
    this.cellW = Math.max(1, Math.ceil(bounds.w * density));
    this.cellH = Math.max(1, Math.ceil(bounds.h * density));
  }

  /** Add a named frame. Frames lay out left to right, then wrap. */
  add(name: string, paint: CellPainter): this {
    const i = this.cells.size;
    this.cells.set(name, { col: i % this.cols, row: Math.floor(i / this.cols), paint });
    return this;
  }

  has(name: string): boolean {
    return this.cells.has(name);
  }

  get frameCount(): number {
    return this.cells.size;
  }

  /** True once the bitmap exists. */
  get ready(): boolean {
    return this.canvas != null;
  }

  private ensure(): boolean {
    if (this.canvas) return true;
    if (this.tried) return false;
    this.tried = true;
    const rows = Math.max(1, Math.ceil(this.cells.size / this.cols));
    const canvas = createCanvas(this.cols * this.cellW, rows * this.cellH);
    if (!canvas) return false;
    const ctx = (canvas as { getContext(t: '2d'): CanvasRenderingContext2D | null }).getContext('2d');
    if (!ctx) return false;
    for (const cell of this.cells.values()) {
      ctx.save();
      ctx.translate(cell.col * this.cellW, cell.row * this.cellH);
      ctx.scale(this.density, this.density);
      ctx.translate(-this.bounds.x, -this.bounds.y);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      cell.paint(ctx);
      ctx.restore();
    }
    this.canvas = canvas;
    return true;
  }

  /**
   * Draw one frame into the current coordinate space. The space must use the
   * sheet's art units. Returns false when the sheet could not be built.
   */
  draw(ctx: CanvasRenderingContext2D, name: string, alpha = 1): boolean {
    if (!this.ensure() || !this.canvas) return false;
    const cell = this.cells.get(name);
    if (!cell) return false;
    const prev = ctx.globalAlpha;
    if (alpha !== 1) ctx.globalAlpha = prev * alpha;
    ctx.drawImage(
      this.canvas as CanvasImageSource,
      cell.col * this.cellW,
      cell.row * this.cellH,
      this.cellW,
      this.cellH,
      this.bounds.x,
      this.bounds.y,
      this.cellW / this.density,
      this.cellH / this.density,
    );
    ctx.globalAlpha = prev;
    return true;
  }
}
