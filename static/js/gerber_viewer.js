/**
 * INTERACTIVE MULTI-LAYER GERBER RS-274X & EXCELLON DRILL VIEWER
 * Hỗ trợ xem trực tuyến file Gerber xuất từ Altium Designer (.zip hoặc file lẻ)
 * Tính năng: Bật/tắt lớp, Zoom/Pan, Lật mặt Bottom, Đọc tọa độ & Thước đo khoảng cách (mm / mil).
 */

class GerberCanvasViewer {
    constructor(canvasEl, opts = {}) {
        this.canvas = canvasEl;
        this.ctx = canvasEl.getContext('2d');
        this.onCoords = opts.onCoords || (() => {});
        this.onMeasure = opts.onMeasure || (() => {});
        this.layers = [];
        this.bounds = { minX: 0, maxX: 60, minY: 0, maxY: 40 };
        this.scale = 8;
        this.offsetX = 40;
        this.offsetY = 40;
        this.flipX = false;
        this.measureMode = false;
        this.measurePts = [];
        this.isDragging = false;
        this.lastMouse = { x: 0, y: 0 };
        this._bindEvents();
    }

    classifyLayerMeta(filename) {
        const low = String(filename || '').toLowerCase();
        if (/\.(gtl)$/.test(low) || low.includes('top_copper') || low.includes('toplayer') || low.includes('_gtl')) {
            return { key: 'top_copper', label: 'Top Copper (GTL)', color: '#ef4444', alpha: 0.9, order: 3 };
        }
        if (/\.(gbl)$/.test(low) || low.includes('bottom_copper') || low.includes('bottomlayer') || low.includes('_gbl')) {
            return { key: 'bot_copper', label: 'Bottom Copper (GBL)', color: '#3b82f6', alpha: 0.85, order: 2 };
        }
        if (/\.(gts)$/.test(low) || low.includes('top_solder') || low.includes('topmask') || low.includes('_gts')) {
            return { key: 'top_mask', label: 'Top Solder Mask (GTS)', color: '#10b981', alpha: 0.35, order: 4 };
        }
        if (/\.(gbs)$/.test(low) || low.includes('bottom_solder') || low.includes('bottommask') || low.includes('_gbs')) {
            return { key: 'bot_mask', label: 'Bottom Solder Mask (GBS)', color: '#14b8a6', alpha: 0.28, order: 1 };
        }
        if (/\.(gto)$/.test(low) || low.includes('top_silk') || low.includes('topoverlay') || low.includes('_gto')) {
            return { key: 'top_silk', label: 'Top Silkscreen (GTO)', color: '#facc15', alpha: 0.95, order: 6 };
        }
        if (/\.(gbo)$/.test(low) || low.includes('bottom_silk') || low.includes('bottomoverlay') || low.includes('_gbo')) {
            return { key: 'bot_silk', label: 'Bottom Silkscreen (GBO)', color: '#fb923c', alpha: 0.85, order: 5 };
        }
        if (/\.(gko|gm\d+)$/.test(low) || low.includes('keepout') || low.includes('outline') || low.includes('profile') || low.includes('mechanical')) {
            return { key: 'outline', label: 'Board Outline (GKO/GM1)', color: '#e879f9', alpha: 1.0, order: 7 };
        }
        if (/\.(drl|xln)$/.test(low) || (low.endsWith('.txt') && (low.includes('drill') || low.includes('nc') || low.includes('round') || low.includes('slot')))) {
            return { key: 'drill', label: 'NC Drill (Excellon)', color: '#f8fafc', alpha: 0.95, order: 8 };
        }
        if (low.endsWith('.txt')) {
            return { key: 'maybe_drill', label: 'NC Drill (Excellon)', color: '#f8fafc', alpha: 0.95, order: 8 };
        }
        if (/\.(gbr|art|pho|gtp|gbp)$/.test(low)) {
            return { key: 'other', label: filename, color: '#a78bfa', alpha: 0.7, order: 4 };
        }
        return null;
    }

    parseRs274x(text) {
        const up = text.toUpperCase();
        const unit = up.includes('%MOIN') ? 'in' : 'mm';
        const toMm = unit === 'in' ? 25.4 : 1.0;

        let xInt = 2, xDec = 4, yInt = 2, yDec = 4;
        let zeroMode = 'L';
        const fsMatch = up.match(/%FS([LT])?([AI])?X(\d)(\d)Y(\d)(\d)/);
        if (fsMatch) {
            zeroMode = fsMatch[1] || 'L';
            xInt = parseInt(fsMatch[3], 10);
            xDec = parseInt(fsMatch[4], 10);
            yInt = parseInt(fsMatch[5], 10);
            yDec = parseInt(fsMatch[6], 10);
        }

        const decodeCoord = (raw, intDigits, decDigits) => {
            const sign = raw.startsWith('-') ? -1 : 1;
            let digits = raw.replace(/^[+-]/, '');
            if (zeroMode === 'T') {
                const total = intDigits + decDigits;
                digits = digits.padEnd(total, '0');
            }
            return sign * (parseInt(digits, 10) / Math.pow(10, decDigits)) * toMm;
        };

        const apertures = {};
        const apRegex = /%ADD(\d+)([CROP]),([^%*]+)/g;
        let m;
        while ((m = apRegex.exec(up)) !== null) {
            const id = parseInt(m[1], 10);
            const shape = m[2];
            const nums = m[3].split('X').map(v => parseFloat(v) * toMm);
            apertures[id] = {
                shape,
                w: nums[0] || 0.2,
                h: nums[1] || nums[0] || 0.2
            };
        }

        const primitives = [];
        let curD = null, curX = 0, curY = 0;
        let interp = 1; // 1=linear, 2=CW, 3=CCW
        let inRegion = false;
        let regionPts = [];
        let polarity = 'D';
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

        const trackPt = (x, y) => {
            if (!isFinite(x) || !isFinite(y)) return;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        };

        // Split by '*' commands
        const cmds = text.replace(/\r|\n/g, '').split('*');
        for (let rawCmd of cmds) {
            const cmd = rawCmd.trim();
            if (!cmd) continue;
            if (cmd.startsWith('%')) {
                if (cmd.includes('LPC')) polarity = 'C';
                else if (cmd.includes('LPD')) polarity = 'D';
                continue;
            }
            if (cmd.startsWith('G04')) continue;
            if (cmd.includes('G36')) {
                inRegion = true;
                regionPts = [];
                continue;
            }
            if (cmd.includes('G37')) {
                if (inRegion && regionPts.length >= 3) {
                    primitives.push({ type: 'poly', pts: regionPts, polarity });
                }
                inRegion = false;
                regionPts = [];
                continue;
            }
            if (/^G0?1\b/.test(cmd)) interp = 1;
            else if (/^G0?2\b/.test(cmd)) interp = 2;
            else if (/^G0?3\b/.test(cmd)) interp = 3;

            const dSel = cmd.match(/(?:^|G54)D(\d+)$/);
            if (dSel && parseInt(dSel[1], 10) >= 10) {
                curD = parseInt(dSel[1], 10);
                continue;
            }

            const xm = cmd.match(/X([+-]?\d+)/);
            const ym = cmd.match(/Y([+-]?\d+)/);
            const im = cmd.match(/I([+-]?\d+)/);
            const jm = cmd.match(/J([+-]?\d+)/);
            const opm = cmd.match(/D0([123])$/);

            const nextX = xm ? decodeCoord(xm[1], xInt, xDec) : curX;
            const nextY = ym ? decodeCoord(ym[1], yInt, yDec) : curY;
            const iVal = im ? decodeCoord(im[1], xInt, xDec) : 0;
            const jVal = jm ? decodeCoord(jm[1], yInt, yDec) : 0;
            const op = opm ? parseInt(opm[1], 10) : (xm || ym ? (inRegion ? 1 : 1) : 0);

            if (inRegion) {
                if (op === 2) {
                    if (regionPts.length >= 3) primitives.push({ type: 'poly', pts: regionPts, polarity });
                    regionPts = [{ x: nextX, y: nextY }];
                } else if (op === 1) {
                    if (!regionPts.length) regionPts.push({ x: curX, y: curY });
                    regionPts.push({ x: nextX, y: nextY });
                }
                trackPt(nextX, nextY);
                curX = nextX;
                curY = nextY;
                continue;
            }

            const ap = (curD && apertures[curD]) ? apertures[curD] : { shape: 'C', w: 0.25, h: 0.25 };
            if (op === 1) {
                trackPt(curX, curY);
                trackPt(nextX, nextY);
                if ((interp === 2 || interp === 3) && (iVal !== 0 || jVal !== 0)) {
                    const cx = curX + iVal;
                    const cy = curY + jVal;
                    const r = Math.hypot(iVal, jVal);
                    const a0 = Math.atan2(curY - cy, curX - cx);
                    const a1 = Math.atan2(nextY - cy, nextX - cx);
                    primitives.push({
                        type: 'arc',
                        cx, cy, r, a0, a1,
                        ccw: interp === 3,
                        width: ap.w,
                        polarity
                    });
                } else {
                    primitives.push({
                        type: 'line',
                        x1: curX, y1: curY, x2: nextX, y2: nextY,
                        width: ap.w,
                        polarity
                    });
                }
            } else if (op === 3) {
                trackPt(nextX, nextY);
                primitives.push({
                    type: 'flash',
                    x: nextX, y: nextY,
                    shape: ap.shape,
                    w: ap.w,
                    h: ap.h,
                    polarity
                });
            }
            curX = nextX;
            curY = nextY;
        }

        return { primitives, minX, maxX, minY, maxY };
    }

    parseExcellon(text) {
        const up = text.toUpperCase();
        const isMetric = up.includes('METRIC');
        const toMm = isMetric ? 1.0 : 25.4;
        const tools = {};
        const tRegex = /T0*(\d+)C([0-9.]+)/g;
        let m;
        while ((m = tRegex.exec(up)) !== null) {
            tools[parseInt(m[1], 10)] = parseFloat(m[2]) * toMm;
        }

        const primitives = [];
        let curTool = 1;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

        const decodeExCoord = (valStr) => {
            if (valStr.includes('.')) return parseFloat(valStr) * toMm;
            const sign = valStr.startsWith('-') ? -1 : 1;
            const digits = valStr.replace(/^[+-]/, '');
            const dec = isMetric ? 3 : 4;
            return sign * (parseInt(digits, 10) / Math.pow(10, dec)) * toMm;
        };

        for (const rawLine of text.split(/\r?\n/)) {
            const line = rawLine.trim().toUpperCase();
            if (!line || line.startsWith(';')) continue;
            const ts = line.match(/^T0*(\d+)$/);
            if (ts) {
                curTool = parseInt(ts[1], 10);
                continue;
            }
            const hm = line.match(/^X([+-]?[0-9.]+)Y([+-]?[0-9.]+)/);
            if (hm) {
                const x = decodeExCoord(hm[1]);
                const y = decodeExCoord(hm[2]);
                const dia = tools[curTool] || 0.8;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                primitives.push({ type: 'drill', x, y, dia });
            }
        }
        return { primitives, minX, maxX, minY, maxY };
    }

    async loadFromFiles(fileEntries) {
        // fileEntries: array of { name, text }
        this.layers = [];
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

        for (const entry of fileEntries) {
            let meta = this.classifyLayerMeta(entry.name);
            if (!meta) continue;
            if (meta.key === 'maybe_drill') {
                if (!/(M48|T0*\d+C[0-9.]+)/i.test(entry.text)) continue;
                meta = { ...meta, key: 'drill' };
            }
            let parsed;
            if (meta.key === 'drill') {
                parsed = this.parseExcellon(entry.text);
            } else if (entry.text.includes('%FS') || entry.text.includes('%ADD') || entry.text.includes('D01*')) {
                parsed = this.parseRs274x(entry.text);
            } else {
                continue;
            }
            if (!parsed.primitives.length) continue;

            if (parsed.minX < minX) minX = parsed.minX;
            if (parsed.maxX > maxX) maxX = parsed.maxX;
            if (parsed.minY < minY) minY = parsed.minY;
            if (parsed.maxY > maxY) maxY = parsed.maxY;

            this.layers.push({
                ...meta,
                filename: entry.name,
                visible: true,
                primitives: parsed.primitives
            });
        }

        this.layers.sort((a, b) => a.order - b.order);
        if (isFinite(minX) && maxX > minX) {
            this.bounds = { minX, maxX, minY, maxY };
        } else {
            this.bounds = { minX: 0, maxX: 60, minY: 0, maxY: 40 };
        }
        this.fitBoard();
        return this.layers;
    }

    async loadFromZipBlob(blobOrArrayBuffer) {
        if (!window.JSZip) return [];
        const zip = await window.JSZip.loadAsync(blobOrArrayBuffer);
        const entries = [];
        for (const [path, fileObj] of Object.entries(zip.files)) {
            if (fileObj.dir) continue;
            const name = path.split('/').pop();
            if (this.classifyLayerMeta(name)) {
                const text = await fileObj.async('string');
                entries.push({ name, text });
            }
        }
        return this.loadFromFiles(entries);
    }

    fitBoard() {
        const w = this.canvas.width;
        const h = this.canvas.height;
        const bw = Math.max(5, this.bounds.maxX - this.bounds.minX);
        const bh = Math.max(5, this.bounds.maxY - this.bounds.minY);
        const pad = 36;
        this.scale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
        const cx = (this.bounds.minX + this.bounds.maxX) / 2;
        const cy = (this.bounds.minY + this.bounds.maxY) / 2;
        this.offsetX = w / 2 - (this.flipX ? -cx : cx) * this.scale;
        this.offsetY = h / 2 + cy * this.scale;
        this.render();
    }

    worldToScreen(wx, wy) {
        const sx = (this.flipX ? -wx : wx) * this.scale + this.offsetX;
        const sy = -wy * this.scale + this.offsetY;
        return { x: sx, y: sy };
    }

    screenToWorld(sx, sy) {
        const rawX = (sx - this.offsetX) / this.scale;
        const wx = this.flipX ? -rawX : rawX;
        const wy = -(sy - this.offsetY) / this.scale;
        return { x: wx, y: wy };
    }

    render() {
        const ctx = this.ctx;
        const W = this.canvas.width;
        const H = this.canvas.height;

        ctx.fillStyle = '#090d16';
        ctx.fillRect(0, 0, W, H);

        // Draw 5mm & 10mm reference grid
        const stepMm = this.scale > 15 ? 2 : (this.scale > 6 ? 5 : 10);
        const topLeft = this.screenToWorld(0, 0);
        const botRight = this.screenToWorld(W, H);
        const gx0 = Math.floor(Math.min(topLeft.x, botRight.x) / stepMm) * stepMm;
        const gx1 = Math.ceil(Math.max(topLeft.x, botRight.x) / stepMm) * stepMm;
        const gy0 = Math.floor(Math.min(topLeft.y, botRight.y) / stepMm) * stepMm;
        const gy1 = Math.ceil(Math.max(topLeft.y, botRight.y) / stepMm) * stepMm;

        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.beginPath();
        for (let x = gx0; x <= gx1; x += stepMm) {
            const p = this.worldToScreen(x, 0);
            ctx.moveTo(p.x, 0);
            ctx.lineTo(p.x, H);
        }
        for (let y = gy0; y <= gy1; y += stepMm) {
            const p = this.worldToScreen(0, y);
            ctx.moveTo(0, p.y);
            ctx.lineTo(W, p.y);
        }
        ctx.stroke();

        // Render visible layers
        for (const layer of this.layers) {
            if (!layer.visible) continue;
            ctx.save();
            ctx.globalAlpha = layer.alpha;
            ctx.strokeStyle = layer.color;
            ctx.fillStyle = layer.color;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            for (const p of layer.primitives) {
                if (p.polarity === 'C') continue;
                if (p.type === 'line') {
                    const a = this.worldToScreen(p.x1, p.y1);
                    const b = this.worldToScreen(p.x2, p.y2);
                    ctx.lineWidth = Math.max(1, p.width * this.scale);
                    ctx.beginPath();
                    ctx.moveTo(a.x, a.y);
                    ctx.lineTo(b.x, b.y);
                    ctx.stroke();
                } else if (p.type === 'arc') {
                    const c = this.worldToScreen(p.cx, p.cy);
                    ctx.lineWidth = Math.max(1, p.width * this.scale);
                    ctx.beginPath();
                    // Canvas Y is inverted
                    const sa = -p.a0;
                    const ea = -p.a1;
                    ctx.arc(c.x, c.y, p.r * this.scale, sa, ea, p.ccw);
                    ctx.stroke();
                } else if (p.type === 'flash') {
                    const c = this.worldToScreen(p.x, p.y);
                    const pw = Math.max(2, p.w * this.scale);
                    const ph = Math.max(2, p.h * this.scale);
                    if (p.shape === 'R') {
                        ctx.fillRect(c.x - pw / 2, c.y - ph / 2, pw, ph);
                    } else if (p.shape === 'O') {
                        ctx.beginPath();
                        ctx.roundRect ? ctx.roundRect(c.x - pw / 2, c.y - ph / 2, pw, ph, Math.min(pw, ph) / 2) : ctx.rect(c.x - pw / 2, c.y - ph / 2, pw, ph);
                        ctx.fill();
                    } else {
                        ctx.beginPath();
                        ctx.arc(c.x, c.y, pw / 2, 0, Math.PI * 2);
                        ctx.fill();
                    }
                } else if (p.type === 'poly') {
                    ctx.beginPath();
                    p.pts.forEach((pt, idx) => {
                        const sp = this.worldToScreen(pt.x, pt.y);
                        if (idx === 0) ctx.moveTo(sp.x, sp.y);
                        else ctx.lineTo(sp.x, sp.y);
                    });
                    ctx.closePath();
                    ctx.fill();
                } else if (p.type === 'drill') {
                    const c = this.worldToScreen(p.x, p.y);
                    const r = Math.max(2, (p.dia * this.scale) / 2);
                    ctx.fillStyle = '#090d16';
                    ctx.beginPath();
                    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.strokeStyle = '#e2e8f0';
                    ctx.lineWidth = 1.2;
                    ctx.stroke();
                }
            }
            ctx.restore();
        }

        // Draw measurement ruler if active
        if (this.measurePts.length >= 1) {
            ctx.save();
            const p1 = this.worldToScreen(this.measurePts[0].x, this.measurePts[0].y);
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.arc(p1.x, p1.y, 4, 0, Math.PI * 2);
            ctx.fill();
            if (this.measurePts.length === 2) {
                const p2 = this.worldToScreen(this.measurePts[1].x, this.measurePts[1].y);
                ctx.strokeStyle = '#38bdf8';
                ctx.lineWidth = 2;
                ctx.setLineDash([5, 4]);
                ctx.beginPath();
                ctx.moveTo(p1.x, p1.y);
                ctx.lineTo(p2.x, p2.y);
                ctx.stroke();
                ctx.fillStyle = '#38bdf8';
                ctx.beginPath();
                ctx.arc(p2.x, p2.y, 4, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }
    }

    _bindEvents() {
        this.canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const rect = this.canvas.getBoundingClientRect();
            const mx = (e.clientX - rect.left) * (this.canvas.width / rect.width);
            const my = (e.clientY - rect.top) * (this.canvas.height / rect.height);
            const before = this.screenToWorld(mx, my);
            const factor = e.deltaY < 0 ? 1.18 : 0.85;
            this.scale = Math.max(0.5, Math.min(200, this.scale * factor));
            const after = this.worldToScreen(before.x, before.y);
            this.offsetX += mx - after.x;
            this.offsetY += my - after.y;
            this.render();
        }, { passive: false });

        this.canvas.addEventListener('mousedown', (e) => {
            const rect = this.canvas.getBoundingClientRect();
            const mx = (e.clientX - rect.left) * (this.canvas.width / rect.width);
            const my = (e.clientY - rect.top) * (this.canvas.height / rect.height);

            if (this.measureMode) {
                const wpt = this.screenToWorld(mx, my);
                if (this.measurePts.length >= 2) this.measurePts = [];
                this.measurePts.push(wpt);
                if (this.measurePts.length === 2) {
                    const dx = Math.abs(this.measurePts[1].x - this.measurePts[0].x);
                    const dy = Math.abs(this.measurePts[1].y - this.measurePts[0].y);
                    const d = Math.hypot(dx, dy);
                    this.onMeasure({ dx, dy, d });
                } else {
                    this.onMeasure(null);
                }
                this.render();
                return;
            }
            this.isDragging = true;
            this.lastMouse = { x: e.clientX, y: e.clientY };
        });

        window.addEventListener('mousemove', (e) => {
            const rect = this.canvas.getBoundingClientRect();
            if (e.target === this.canvas) {
                const mx = (e.clientX - rect.left) * (this.canvas.width / rect.width);
                const my = (e.clientY - rect.top) * (this.canvas.height / rect.height);
                const wpt = this.screenToWorld(mx, my);
                this.onCoords(wpt);
            }
            if (!this.isDragging) return;
            const scaleCss = this.canvas.width / rect.width;
            this.offsetX += (e.clientX - this.lastMouse.x) * scaleCss;
            this.offsetY += (e.clientY - this.lastMouse.y) * scaleCss;
            this.lastMouse = { x: e.clientX, y: e.clientY };
            this.render();
        });

        window.addEventListener('mouseup', () => {
            this.isDragging = false;
        });
    }
}
