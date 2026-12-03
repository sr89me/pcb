/**
 * CLIENT-SIDE IPC AI GRADER & FILE ANALYZER ENGINE (v1.0)
 * Hỗ trợ chấm điểm tự động theo chuẩn IPC-2221, IPC-2152, IPC-7351, IPC-A-610 & DFM
 * Hoạt động cả ở chế độ Local Flask Server lẫn Static Web / GitHub Pages!
 */

class IPCAutoGrader {
    stripAccents(str) {
        if (!str) return '';
        return String(str)
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
    }

    /**
     * Tính độ rộng đường mạch theo chuẩn IPC-2152 / IPC-2221
     * Công thức IPC-2221: I = k * (dT^0.44) * (A^0.725), A = Width * Thickness
     */
    calcIpc2152TraceWidth(currentAmps, copperOz = 1, tempRiseC = 10, isExternal = true) {
        const k = isExternal ? 0.048 : 0.024;
        const b = 0.44;
        const c = 0.725;
        const I = Math.max(0.01, Number(currentAmps) || 0.5);
        const dT = Math.max(1, Number(tempRiseC) || 10);
        const areaMils2 = Math.pow(I / (k * Math.pow(dT, b)), 1 / c);
        const thicknessMils = copperOz * 1.378; // 1 oz = 1.378 mil (35 um)
        const widthMils = areaMils2 / thicknessMils;
        const widthMm = widthMils * 0.0254;
        return {
            widthMils: Math.round(widthMils * 10) / 10,
            widthMm: Math.round(widthMm * 100) / 100,
            areaMils2: Math.round(areaMils2 * 10) / 10
        };
    }

    classifyGerberLayer(fname) {
        const low = String(fname || '').toLowerCase();
        if (low.endsWith('.gtl') || low.includes('top_copper') || low.includes('toplayer') || low.includes('_gtl')) return 'Top Copper (GTL)';
        if (low.endsWith('.gbl') || low.includes('bottom_copper') || low.includes('bottomlayer') || low.includes('_gbl')) return 'Bottom Copper (GBL)';
        if (low.endsWith('.gts') || low.includes('top_solder') || low.includes('topmask') || low.includes('_gts')) return 'Top Solder Mask (GTS)';
        if (low.endsWith('.gbs') || low.includes('bottom_solder') || low.includes('bottommask') || low.includes('_gbs')) return 'Bottom Solder Mask (GBS)';
        if (low.endsWith('.gto') || low.includes('top_silk') || low.includes('topoverlay') || low.includes('_gto')) return 'Top Silkscreen (GTO)';
        if (low.endsWith('.gbo') || low.includes('bottom_silk') || low.includes('bottomoverlay') || low.includes('_gbo')) return 'Bottom Silkscreen (GBO)';
        if (/\.(gko|gm\d+)$/.test(low) || low.includes('keepout') || low.includes('outline') || low.includes('profile') || low.includes('mechanical')) {
            return 'Board Outline / Mechanical (GKO/GM1)';
        }
        if (/\.(drl|xln)$/.test(low) || (low.endsWith('.txt') && (low.includes('drill') || low.includes('nc') || low.includes('round')))) {
            return 'NC Drill (Excellon)';
        }
        if (/\.(gbr|art|pho)$/.test(low)) return 'Gerber Layer (.gbr)';
        return null;
    }

    parseRs274xText(text) {
        const up = text.toUpperCase();
        const unit = (up.includes('%MOIN') || /\bG70\*/.test(up)) ? 'in' : 'mm';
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
                digits = digits.padEnd(intDigits + decDigits, '0');
            }
            return sign * (parseInt(digits, 10) / Math.pow(10, decDigits)) * toMm;
        };

        const apertures = {};
        const apRegex = /%ADD(\d+)([CRO]),([0-9.]+)(?:X([0-9.]+))?/g;
        let m;
        while ((m = apRegex.exec(up)) !== null) {
            apertures[parseInt(m[1], 10)] = {
                shape: m[2],
                sizeMm: parseFloat(m[3]) * toMm
            };
        }

        let curD = null, curX = 0, curY = 0;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        const traceWidths = [];
        const lines = text.split(/\r?\n/);

        for (let rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith('%') || line.startsWith('G04')) continue;

            const dm = line.match(/\b(?:G54)?D(\d+)\*/);
            if (dm) {
                const dn = parseInt(dm[1], 10);
                if (dn >= 10) curD = dn;
            }
            const xm = line.match(/X([+-]?\d+)/);
            const ym = line.match(/Y([+-]?\d+)/);
            const opm = line.match(/D0([123])\*/);

            if (xm) curX = decodeCoord(xm[1], xInt, xDec);
            if (ym) curY = decodeCoord(ym[1], yInt, yDec);

            if (xm || ym) {
                if (curX < minX) minX = curX;
                if (curX > maxX) maxX = curX;
                if (curY < minY) minY = curY;
                if (curY > maxY) maxY = curY;
            }
            if (opm && opm[1] === '1' && curD && apertures[curD]) {
                const ap = apertures[curD];
                if (ap.shape === 'C' && ap.sizeMm >= 0.02 && ap.sizeMm <= 15.0) {
                    traceWidths.push(ap.sizeMm);
                }
            }
        }

        const widthMm = (maxX > minX && maxX !== -Infinity) ? Math.round((maxX - minX) * 100) / 100 : null;
        const heightMm = (maxY > minY && maxY !== -Infinity) ? Math.round((maxY - minY) * 100) / 100 : null;
        return { widthMm, heightMm, traceWidths };
    }

    async analyzeImageFile(file) {
        return new Promise((resolve) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                const w = img.naturalWidth;
                const h = img.naturalHeight;
                let redRatio = 0, blueRatio = 0;
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = 120;
                    canvas.height = 90;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, 120, 90);
                    const data = ctx.getImageData(0, 0, 120, 90).data;
                    let rCnt = 0, bCnt = 0;
                    const total = 120 * 90;
                    for (let i = 0; i < data.length; i += 4) {
                        const r = data[i], g = data[i + 1], b = data[i + 2];
                        if (r > 150 && g < 90 && b < 90) rCnt++;
                        if (b > 140 && r < 100 && g < 130) bCnt++;
                    }
                    redRatio = Math.round((rCnt / total) * 1000) / 1000;
                    blueRatio = Math.round((bCnt / total) * 1000) / 1000;
                } catch (_) {}
                URL.revokeObjectURL(url);
                resolve({
                    filename: file.name,
                    width: w,
                    height: h,
                    high_res: w >= 800 && h >= 450,
                    red_ratio: redRatio,
                    blue_ratio: blueRatio
                });
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve({ filename: file.name, width: 0, height: 0, high_res: false });
            };
            img.src = url;
        });
    }

    async analyzeBomFile(file, examMeta) {
        const res = {
            ok: false,
            row_count: 0,
            columns_found: [],
            has_designator: false,
            has_value: false,
            has_footprint: false,
            has_quantity: false,
            matched_parts: [],
            missing_parts: [...(examMeta.expectedParts || [])],
            preview_rows: []
        };
        if (!file) return res;

        try {
            let rows = [];
            const low = file.name.toLowerCase();
            if (low.endsWith('.csv')) {
                const txt = await file.text();
                rows = txt.split(/\r?\n/).filter(l => l.trim()).map(l => l.split(',').map(c => c.replace(/^"|"$/g, '').trim()));
            } else if (window.XLSX) {
                const buf = await file.arrayBuffer();
                const wb = window.XLSX.read(buf, { type: 'array' });
                const ws = wb.Sheets[wb.SheetNames[0]];
                rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
                    .filter(r => r.some(c => String(c).trim() !== ''));
            } else {
                res.ok = true;
                res.columns_found = ['(Chế độ tĩnh — cần thư viện SheetJS để đọc sâu .xlsx)'];
                return res;
            }

            if (!rows.length) return res;

            let headerIdx = 0;
            for (let i = 0; i < Math.min(10, rows.length); i++) {
                const joined = rows[i].join(' ').toLowerCase();
                if (/(designator|comment|footprint|quantity|qty|libref|value)/.test(joined)) {
                    headerIdx = i;
                    break;
                }
            }
            const headers = rows[headerIdx].map(c => String(c).trim());
            const dataRows = rows.slice(headerIdx + 1);
            res.ok = true;
            res.columns_found = headers.filter(Boolean);
            res.row_count = dataRows.length;
            res.preview_rows = [headers, ...dataRows.slice(0, 150)];

            const hLow = headers.join(' | ').toLowerCase();
            res.has_designator = /(designator|refdes|ky hieu|ten linh kien)/.test(hLow);
            res.has_value = /(comment|value|gia tri|part|description|libref)/.test(hLow);
            res.has_footprint = /(footprint|package|kieu chan)/.test(hLow);
            res.has_quantity = /(quantity|qty|so luong|count)/.test(hLow);

            const allText = dataRows.map(r => r.join(' ')).join('\n').toUpperCase();
            res.matched_parts = [];
            res.missing_parts = [];
            (examMeta.expectedParts || []).forEach(p => {
                if (allText.includes(p.toUpperCase())) res.matched_parts.push(p);
                else res.missing_parts.push(p);
            });
        } catch (e) {
            console.warn('BoM parse error:', e);
        }
        return res;
    }

    async analyzeGerberFiles(files, examMeta) {
        const res = {
            ok: false,
            files_found: [],
            layers_detected: [],
            board_width_mm: null,
            board_height_mm: null,
            size_match: null,
            min_trace_mm: null,
            max_trace_mm: null,
            min_drill_mm: null,
            drill_count: 0
        };
        if (!files || !files.length) return res;

        const blobs = [];
        for (const f of files) {
            if (f.name.toLowerCase().endsWith('.zip') && window.JSZip) {
                try {
                    const zip = await window.JSZip.loadAsync(f);
                    for (const [path, entry] of Object.entries(zip.files)) {
                        if (!entry.dir) {
                            const txt = await entry.async('string');
                            blobs.push({ name: path.split('/').pop(), text: txt });
                        }
                    }
                } catch (_) {
                    blobs.push({ name: f.name, text: '' });
                }
            } else {
                const txt = await f.text().catch(() => '');
                blobs.push({ name: f.name, text: txt });
            }
        }

        const layers = new Set();
        const allTraces = [];
        const allDrills = [];
        let holes = 0;
        let outlineDim = null;
        const copperDims = [];

        for (const b of blobs) {
            res.files_found.push(b.name);
            const lt = this.classifyGerberLayer(b.name);
            if (!lt) continue;
            layers.add(lt);

            if (lt.includes('Drill') && /(T0|T1|METRIC|INCH)/.test(b.text)) {
                const unitMm = b.text.toUpperCase().includes('METRIC');
                const toMm = unitMm ? 1 : 25.4;
                const reTool = /T0*(\d+)C([0-9.]+)/gi;
                let tm;
                while ((tm = reTool.exec(b.text)) !== null) {
                    const d = Math.round(parseFloat(tm[2]) * toMm * 1000) / 1000;
                    if (d >= 0.05 && d <= 10) allDrills.push(d);
                }
                const holeMatches = b.text.match(/^X[+-]?\d+Y[+-]?\d+/gm);
                if (holeMatches) holes += holeMatches.length;
            } else if (b.text.includes('%FS') || b.text.includes('%ADD') || b.text.includes('D01*')) {
                const m = this.parseRs274xText(b.text);
                if (lt.includes('Copper')) {
                    allTraces.push(...m.traceWidths);
                    if (m.widthMm && m.heightMm) copperDims.push([m.widthMm, m.heightMm]);
                }
                if (lt.includes('Outline') && m.widthMm && m.heightMm) {
                    outlineDim = [m.widthMm, m.heightMm];
                }
            }
        }

        res.ok = res.files_found.length > 0;
        res.layers_detected = Array.from(layers).sort();
        const dim = outlineDim || copperDims[0] || null;
        if (dim) {
            res.board_width_mm = dim[0];
            res.board_height_mm = dim[1];
            const tw = examMeta.targetWidthMm;
            const th = examMeta.targetHeightMm;
            res.size_match = (Math.abs(dim[0] - tw) <= 3 && Math.abs(dim[1] - th) <= 3) ||
                             (Math.abs(dim[0] - th) <= 3 && Math.abs(dim[1] - tw) <= 3);
        }
        if (allTraces.length) {
            res.min_trace_mm = Math.round(Math.min(...allTraces) * 1000) / 1000;
            res.max_trace_mm = Math.round(Math.max(...allTraces) * 1000) / 1000;
        }
        if (allDrills.length) {
            res.min_drill_mm = Math.round(Math.min(...allDrills) * 1000) / 1000;
        }
        res.drill_count = holes;
        return res;
    }

    async analyzeProjectFiles(files, studentName, studentId) {
        const res = {
            ok: false,
            files_found: [],
            has_prjpcb: false,
            has_schdoc: false,
            has_pcbdoc: false,
            naming_ok: false
        };
        if (!files || !files.length) return res;

        const names = [];
        for (const f of files) {
            names.push(f.name);
            if (f.name.toLowerCase().endsWith('.zip') && window.JSZip) {
                try {
                    const zip = await window.JSZip.loadAsync(f);
                    Object.keys(zip.files).forEach(k => {
                        if (!zip.files[k].dir) names.push(k.split('/').pop());
                    });
                } catch (_) {}
            }
        }
        res.files_found = Array.from(new Set(names)).sort();
        res.ok = res.files_found.length > 0;

        for (const n of res.files_found) {
            const low = n.toLowerCase();
            if (low.endsWith('.prjpcb')) res.has_prjpcb = true;
            if (low.endsWith('.schdoc')) res.has_schdoc = true;
            if (low.endsWith('.pcbdoc')) res.has_pcbdoc = true;
        }

        const normName = this.stripAccents(studentName).toLowerCase();
        const tokens = normName.split(/\s+/).filter(t => t.length >= 2);
        const hay = this.stripAccents(res.files_found.join(' ')).toLowerCase();
        const hits = tokens.filter(t => hay.includes(t)).length;
        if ((tokens.length > 0 && hits >= Math.max(1, tokens.length - 1)) || (studentId && hay.includes(studentId.toLowerCase()))) {
            res.naming_ok = true;
        }
        return res;
    }

    async fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const s = String(reader.result || '');
                resolve(s.includes(',') ? s.split(',')[1] : s);
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    async callGeminiVisionClient(apiKey, examMeta, schFiles, layFiles, bomRes, gerberRes, projRes, notes) {
        if (!apiKey || (!schFiles.length && !layFiles.length)) return null;
        try {
            const prompt = `Bạn là giảng viên chuyên ngành Thiết kế Mạch in (PCB Design - Altium Designer) chấm điểm bài thi thực hành theo chuẩn IPC-2221, IPC-2152, IPC-7351, IPC-A-610 và DFM.
Đề: ${examMeta.title} (Mã đề ${examMeta.code})
Kích thước PCB yêu cầu: ${examMeta.targetWidthMm} x ${examMeta.targetHeightMm} mm
Trọng tâm kỹ thuật: ${examMeta.ipcFocus}
Ghi chú SV: ${notes || 'Không có'}
Dữ liệu BoM: ${JSON.stringify({ ok: bomRes.ok, rows: bomRes.row_count, matched: bomRes.matched_parts, missing: bomRes.missing_parts })}
Dữ liệu Gerber: ${JSON.stringify({ ok: gerberRes.ok, layers: gerberRes.layers_detected, width: gerberRes.board_width_mm, height: gerberRes.board_height_mm, minTrace: gerberRes.min_trace_mm, maxTrace: gerberRes.max_trace_mm })}
Dữ liệu Project: ${JSON.stringify(projRes)}

Hãy đánh giá các ảnh chụp màn hình Schematic và PCB Layout đính kèm và trả về DUY NHẤT JSON (không markdown):
{
  "vision_schematic_score": <0-20>,
  "vision_layout_score": <0-25>,
  "checks": [
    {"standard": "IPC-2221 / Routing", "name": "...", "pass": true, "score": "...", "msg": "..."},
    {"standard": "IPC-7351 / Placement", "name": "...", "pass": true, "score": "...", "msg": "..."},
    {"standard": "IPC-A-610 / Silkscreen", "name": "...", "pass": true, "score": "...", "msg": "..."},
    {"standard": "Schematic Quality", "name": "...", "pass": true, "score": "...", "msg": "..."}
  ],
  "strengths": ["..."],
  "improvements": ["..."],
  "overall_comment": "..."
}`;
            const parts = [{ text: prompt }];
            const imgs = [...schFiles.slice(0, 2), ...layFiles.slice(0, 2)];
            for (const f of imgs) {
                const b64 = await this.fileToBase64(f);
                parts.push({
                    inline_data: {
                        mime_type: f.type || 'image/png',
                        data: b64
                    }
                });
            }
            const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
            const resp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ parts }] })
            });
            if (!resp.ok) return null;
            const json = await resp.json();
            let txt = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
            txt = txt.replace(/^```json\s*|\s*```$/g, '').trim();
            return JSON.parse(txt);
        } catch (err) {
            console.warn('Gemini Vision fallback:', err);
            return null;
        }
    }

    async gradeClientSide(examMeta, studentName, studentId, slots, notes, geminiApiKey = '') {
        const schImgs = await Promise.all((slots.schematic || []).map(f => this.analyzeImageFile(f)));
        const layImgs = await Promise.all((slots.layout || []).map(f => this.analyzeImageFile(f)));
        const bomRes = await this.analyzeBomFile((slots.bom || [])[0], examMeta);
        const gerberRes = await this.analyzeGerberFiles(slots.gerber || [], examMeta);
        const projRes = await this.analyzeProjectFiles(slots.project || [], studentName, studentId);

        const checks = [];
        const strengths = [];
        const improvements = [];
        let score = 0;

        // A. Project (15đ)
        let projScore = 0;
        if (projRes.ok) {
            projScore += 5;
            if (projRes.has_prjpcb && projRes.has_schdoc && projRes.has_pcbdoc) {
                projScore += 6;
                checks.push({ standard: 'Altium Project', name: 'Đầy đủ file gốc (.PrjPcb, .SchDoc, .PcbDoc)', pass: true, points: '11/11', msg: `Có đủ bộ file Altium (${projRes.files_found.length} file).` });
            } else {
                projScore += 2;
                checks.push({ standard: 'Altium Project', name: 'Cấu trúc file Altium Designer', pass: false, points: '7/11', msg: 'Khuyến nghị nén đủ .PrjPcb, .SchDoc và .PcbDoc vào file .zip.' });
                improvements.push('Đóng gói đầy đủ file .PrjPcb, .SchDoc, .PcbDoc vào file Project nén.');
            }
            if (projRes.naming_ok) {
                projScore += 4;
                checks.push({ standard: 'Quy chuẩn đặt tên', name: 'Đặt tên Project theo Họ tên / MSSV', pass: true, points: '4/4', msg: 'Tên Project tuân thủ quy định đề thi.' });
            } else {
                checks.push({ standard: 'Quy chuẩn đặt tên', name: 'Đặt tên Project theo Họ tên / MSSV', pass: false, points: '0/4', msg: 'Chưa thấy tên sinh viên trong tên Project.' });
                improvements.push('Đặt tên Project Altium là Họ và tên sinh viên.');
            }
        } else {
            checks.push({ standard: 'Altium Project', name: 'File Project gốc Altium', pass: false, points: '0/15', msg: 'Chưa upload file Project Altium.' });
            improvements.push('Upload file Project gốc Altium (.zip / .PrjPcb).');
        }
        score += projScore;

        // B. BoM (20đ)
        let bomScore = 0;
        if (bomRes.ok) {
            bomScore += 6;
            const colHits = [bomRes.has_designator, bomRes.has_value, bomRes.has_footprint, bomRes.has_quantity].filter(Boolean).length;
            bomScore += Math.round((colHits / 4) * 6);
            const totExp = (examMeta.expectedParts || []).length;
            const matchCnt = bomRes.matched_parts.length;
            bomScore += totExp > 0 ? Math.round((matchCnt / totExp) * 8) : 8;
            const bomPass = colHits >= 3 && matchCnt >= Math.max(1, totExp - 2);
            checks.push({
                standard: 'BoM / IPC-2615',
                name: 'Cấu trúc & Đối chiếu linh kiện BoM Excel',
                pass: bomPass,
                points: `${bomScore}/20`,
                msg: `Đọc được ${bomRes.row_count} dòng linh kiện; ${colHits}/4 cột chuẩn; khớp ${matchCnt}/${totExp} từ khóa linh kiện đề ${examMeta.code}.`
            });
            if (bomRes.missing_parts.length) {
                improvements.push(`Kiểm tra BoM các giá trị chưa thấy khớp: ${bomRes.missing_parts.join(', ')}.`);
            } else {
                strengths.push('Bảng BoM Excel đầy đủ cột và khớp linh kiện theo sơ đồ nguyên lý.');
            }
        } else {
            checks.push({ standard: 'BoM / IPC-2615', name: 'File Excel BoM', pass: false, points: '0/20', msg: 'Chưa upload file BoM Excel (.xlsx / .csv).' });
            improvements.push('Xuất file Excel BoM từ Altium (Reports -> Bill of Materials).');
        }
        score += bomScore;

        // C. Gerber (30đ)
        let gerberScore = 0;
        if (gerberRes.ok) {
            gerberScore += 6;
            const layers = gerberRes.layers_detected;
            const hasC = layers.some(l => l.includes('Copper'));
            const hasM = layers.some(l => l.includes('Mask'));
            const hasS = layers.some(l => l.includes('Silkscreen'));
            const hasO = layers.some(l => l.includes('Outline'));
            const hasD = layers.some(l => l.includes('Drill'));
            const lp = (hasC ? 4 : 0) + (hasM ? 2 : 0) + (hasS ? 2 : 0) + (hasO ? 3 : 0) + (hasD ? 3 : 0);
            gerberScore += Math.min(10, Math.round((lp * 10) / 14));
            checks.push({
                standard: 'DFM / Gerber RS-274X',
                name: 'Bộ lớp sản xuất Gerber & NC Drill',
                pass: layers.length >= 5,
                points: `${Math.min(16, gerberScore)}/16`,
                msg: `Phát hiện ${layers.length} lớp: ${layers.length ? layers.join(', ') : 'chưa chuẩn hóa tên lớp'}.`
            });

            if (gerberRes.board_width_mm && gerberRes.board_height_mm) {
                if (gerberRes.size_match) {
                    gerberScore += 7;
                    checks.push({
                        standard: 'IPC-2221 / Kích thước PCB',
                        name: `Kích thước bo mạch (${examMeta.targetWidthMm}×${examMeta.targetHeightMm} mm)`,
                        pass: true,
                        points: '7/7',
                        msg: `Đo từ Gerber đạt ${gerberRes.board_width_mm} × ${gerberRes.board_height_mm} mm — khớp chuẩn đề bài.`
                    });
                    strengths.push(`Kích thước mạch (${gerberRes.board_width_mm}×${gerberRes.board_height_mm} mm) đúng yêu cầu đề thi.`);
                } else {
                    gerberScore += 2;
                    checks.push({
                        standard: 'IPC-2221 / Kích thước PCB',
                        name: `Kích thước bo mạch (${examMeta.targetWidthMm}×${examMeta.targetHeightMm} mm)`,
                        pass: false,
                        points: '2/7',
                        msg: `Đo từ Gerber là ${gerberRes.board_width_mm} × ${gerberRes.board_height_mm} mm, lệch yêu cầu ${examMeta.targetWidthMm} × ${examMeta.targetHeightMm} mm.`
                    });
                    improvements.push(`Chỉnh kích thước Board Shape đúng ${examMeta.targetWidthMm}×${examMeta.targetHeightMm} mm.`);
                }
            } else {
                gerberScore += 2;
                checks.push({ standard: 'IPC-2221 / Kích thước PCB', name: 'Đo kích thước từ Gerber', pass: false, points: '2/7', msg: 'Chưa đo được đường bao Outline/Mechanical trong Gerber.' });
            }

            let tp = 0;
            const tMsgs = [];
            if (gerberRes.min_trace_mm !== null) {
                if (gerberRes.min_trace_mm >= 0.15) {
                    tp += 4;
                    tMsgs.push(`Min trace = ${gerberRes.min_trace_mm} mm (${(gerberRes.min_trace_mm / 0.0254).toFixed(1)} mil) đạt chuẩn DFM ≥ 6 mil`);
                } else {
                    tp += 1;
                    tMsgs.push(`Min trace = ${gerberRes.min_trace_mm} mm (< 6 mil) hơi mảnh`);
                    improvements.push('Tăng độ rộng dây tối thiểu ≥ 0.25mm (10 mil) cho tín hiệu.');
                }
                if (gerberRes.max_trace_mm >= examMeta.minPowerTraceMm * 0.8) {
                    tp += 2;
                    tMsgs.push(`Max trace = ${gerberRes.max_trace_mm} mm phù hợp đường nguồn`);
                } else {
                    tMsgs.push(`Max trace = ${gerberRes.max_trace_mm} mm (khuyến nghị đường nguồn ≥ ${examMeta.minPowerTraceMm} mm)`);
                }
            } else {
                tp += 2;
                tMsgs.push('Chưa đọc được độ rộng nét vẽ D01 từ Gerber');
            }
            if (gerberRes.min_drill_mm !== null) {
                if (gerberRes.min_drill_mm >= 0.3) tp += 1;
                tMsgs.push(`Lỗ khoan nhỏ nhất ${gerberRes.min_drill_mm} mm`);
            }
            gerberScore += Math.min(7, tp);
            checks.push({ standard: 'IPC-2152 / DFM Trace & Drill', name: 'Độ rộng đường đồng & Lỗ khoan', pass: tp >= 5, points: `${Math.min(7, tp)}/7`, msg: tMsgs.join('; ') });
        } else {
            checks.push({ standard: 'DFM / Gerber RS-274X', name: 'File xuất sản xuất Gerber & NC Drill', pass: false, points: '0/30', msg: 'Chưa upload file Gerber.' });
            improvements.push('Xuất file Gerber & NC Drill từ Altium và nén .zip để upload.');
        }
        score += gerberScore;

        // D. Schematic & Layout Images (35đ)
        const visionRes = await this.callGeminiVisionClient(
            geminiApiKey, examMeta, slots.schematic || [], slots.layout || [], bomRes, gerberRes, projRes, notes
        );

        let aiMode = 'Phân tích Kỹ thuật Tự động (Gerber / BoM / Project / Chuẩn IPC)';
        let aiSummary = '';

        if (visionRes) {
            const vs = Math.min(15, Math.max(0, (Number(visionRes.vision_schematic_score) || 12) * 15 / 20));
            const vl = Math.min(20, Math.max(0, (Number(visionRes.vision_layout_score) || 16) * 20 / 25));
            score += Math.round((vs + vl) * 10) / 10;
            (visionRes.checks || []).forEach(vc => {
                checks.push({
                    standard: vc.standard || 'Đánh giá hình ảnh IPC',
                    name: vc.name || 'Kiểm tra trực quan IPC',
                    pass: Boolean(vc.pass),
                    points: String(vc.score || 'IPC'),
                    msg: vc.msg || ''
                });
            });
            strengths.push(...(visionRes.strengths || []));
            improvements.push(...(visionRes.improvements || []));
            aiMode = 'Đánh giá trực quan hình ảnh + Phân tích file kỹ thuật IPC';
            aiSummary = visionRes.overall_comment || '';
        } else {
            let imgScore = 0;
            if (schImgs.length) {
                const hi = schImgs.some(i => i.high_res);
                const pts = hi ? 13 : 10;
                imgScore += pts;
                checks.push({
                    standard: 'Schematic Capture',
                    name: 'Ảnh chụp Sơ đồ nguyên lý',
                    pass: hi,
                    points: `${pts}/15`,
                    msg: `Đã tải ${schImgs.length} ảnh (${schImgs[0].width}×${schImgs[0].height} px).`
                });
            } else {
                checks.push({ standard: 'Schematic Capture', name: 'Ảnh chụp Sơ đồ nguyên lý', pass: false, points: '0/15', msg: 'Chưa upload ảnh sơ đồ nguyên lý.' });
                improvements.push('Upload ảnh chụp màn hình sơ đồ nguyên lý (.SchDoc).');
            }

            if (layImgs.length) {
                const hi = layImgs.some(i => i.high_res);
                const hasLayers = layImgs.some(i => i.red_ratio > 0.01 || i.blue_ratio > 0.01);
                const pts = Math.min(20, 15 + (hi ? 3 : 1) + (hasLayers ? 2 : 0));
                imgScore += pts;
                checks.push({
                    standard: 'IPC-2221 / IPC-7351 Layout',
                    name: 'Ảnh chụp PCB Layout 2D/3D',
                    pass: hi,
                    points: `${pts}/20`,
                    msg: `Đã tải ${layImgs.length} ảnh (${layImgs[0].width}×${layImgs[0].height} px)${hasLayers ? '; nhận diện rõ màu lớp đồng Top/Bottom' : ''}.`
                });
                strengths.push(`Lưu ý trọng tâm IPC cho đề ${examMeta.code}: ${examMeta.ipcFocus}`);
            } else {
                checks.push({ standard: 'IPC-2221 / IPC-7351 Layout', name: 'Ảnh chụp PCB Layout', pass: false, points: '0/20', msg: 'Chưa upload ảnh PCB Layout.' });
                improvements.push('Upload ảnh chụp màn hình PCB Layout (.PcbDoc).');
            }
            score += imgScore;
        }

        const score100 = Math.round(Math.min(100, Math.max(0, score)) * 10) / 10;
        const score10 = Math.round((score100 / 10) * 100) / 100;
        const isPass = score100 >= 50;

        if (!aiSummary) {
            if (score100 >= 85) aiSummary = `Xuất sắc (${score10}/10)! Hồ sơ thiết kế đầy đủ, đạt chuẩn kích thước, BoM, Gerber và các quy tắc IPC.`;
            else if (score100 >= 70) aiSummary = `Khá tốt (${score10}/10)! Bài thiết kế đáp ứng các tiêu chuẩn cơ bản, xem mục khuyến nghị để tối ưu thêm theo IPC.`;
            else if (score100 >= 50) aiSummary = `Đạt mức tối thiểu (${score10}/10). Cần bổ sung/hoàn thiện các mục còn thiếu bên dưới.`;
            else aiSummary = `Chưa đạt (${score10}/10). Thiếu nhiều file bắt buộc hoặc sai lệch thông số kỹ thuật.`;
        }

        return {
            score_100: score100,
            score_10: score10,
            isPass,
            status: isPass ? 'ĐẠT' : 'CẦN BỔ SUNG',
            ai_mode: aiMode,
            summary: aiSummary,
            checks,
            strengths: Array.from(new Set(strengths)),
            improvements: Array.from(new Set(improvements)),
            metrics: {
                bom: bomRes,
                gerber: gerberRes,
                project: projRes,
                schematic_images: schImgs,
                layout_images: layImgs
            }
        };
    }
}

const ipcGraderEngine = new IPCAutoGrader();
