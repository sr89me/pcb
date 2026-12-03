import os
import re
import io
import csv
import json
import uuid
import math
import base64
import zipfile
import datetime
import unicodedata
import urllib.request
import urllib.error
from flask import Flask, request, jsonify, send_from_directory, abort

import openpyxl
from PIL import Image

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SUBMISSIONS_DIR = os.path.join(BASE_DIR, 'submissions')
CONFIG_FILE = os.path.join(BASE_DIR, 'config.json')
INDEX_FILE = os.path.join(SUBMISSIONS_DIR, 'index.json')

os.makedirs(SUBMISSIONS_DIR, exist_ok=True)

app = Flask(__name__, static_folder='static', static_url_path='/static')
app.config['MAX_CONTENT_LENGTH'] = 80 * 1024 * 1024  # 80 MB max upload

COURSE_CODE = '7090324'
COURSE_NAME = 'Thiết kế mạch in'
DEFAULT_DRIVE_FOLDER_URL = 'https://drive.google.com/drive/folders/1skEPjSOQSnhoEoO1HF1t1QeWq1Q_lfgt?usp=sharing'
DEFAULT_DRIVE_FOLDER_ID = '1skEPjSOQSnhoEoO1HF1t1QeWq1Q_lfgt'

# Metadata chuẩn của 6 đề thi giữa kỳ mới cập nhật - 7090324
EXAMS_META = {
    1: {
        'id': 1,
        'code': '01',
        'title': 'Đề 01: Mạch nguồn xung hạ áp (LM2596 - 3.0 A)',
        'target_width_mm': 60.0,
        'target_height_mm': 40.0,
        'min_power_trace_mm': 1.0,
        'expected_parts': ['LM2596', '1N5822', '33', '100', '220', '1.21', '50', '0805', 'TO263'],
        'ipc_focus': 'Mạch nguồn xung 3A (60x40mm): Đúng footprint SMD 0805, TO263-5, DO-214AC, CDRH127, 3296W, Cầu đấu 5.08mm; đường nguồn rộng >= 1.2mm (IPC-2152).'
    },
    2: {
        'id': 2,
        'code': '02',
        'title': 'Đề 02: Module điều khiển 2 MOSFET song song (AOD4184)',
        'target_width_mm': 68.0,
        'target_height_mm': 30.0,
        'min_power_trace_mm': 1.2,
        'expected_parts': ['AOD4184', '100', '10K', '1.8K', '0805', 'TO-252'],
        'ipc_focus': 'Module 2 MOSFET song song (68x30mm): Đúng footprint SMD 0805, TO-252, Jumper 2.54mm, Cầu đấu 5.08mm; phủ đồng dòng lớn và Thermal Via.'
    },
    3: {
        'id': 3,
        'code': '03',
        'title': 'Đề 03: Rơle thời gian dùng IC NE555 và Rơle 5V/10A',
        'target_width_mm': 68.0,
        'target_height_mm': 30.0,
        'min_power_trace_mm': 2.0,
        'expected_parts': ['NE555', 'S8050', '1N4148', '100', '0.1', '1K', '0805', 'SOP-8', 'SOT-23', 'SRD'],
        'ipc_focus': 'Mạch Rơle NE555 (68x30mm): Đúng footprint SOP-8, SOT-23, SRD-05VDC-SL-C, SMD 0805, 3296W, Cầu đấu 5.08mm; cách ly tiếp điểm 10A theo IPC-2221.'
    },
    4: {
        'id': 4,
        'code': '04',
        'title': 'Đề 04: Mạch nửa cầu (Half Bridge) sử dụng IC LM5104',
        'target_width_mm': 60.0,
        'target_height_mm': 40.0,
        'min_power_trace_mm': 1.2,
        'expected_parts': ['LM5104', 'FDD86369', '1N4148', '2.2K', '10E', '47K', '100nF', '220uF', '47uF', '1206', 'TO-252'],
        'ipc_focus': 'Mạch nửa cầu LM5104 (60x40mm): Đúng footprint SMD 1206, TO-252, SOT-80, Tụ nhôm SMD, Jumper 2.54mm, Cầu đấu 5.08mm; tối ưu tụ Bootstrap C5.'
    },
    5: {
        'id': 5,
        'code': '05',
        'title': 'Đề 05: Mạch điều áp xoay chiều dùng Triac (FOD410 & BT137S)',
        'target_width_mm': 60.0,
        'target_height_mm': 40.0,
        'min_power_trace_mm': 1.5,
        'expected_parts': ['FOD410', 'BT137', '360', '470', '330', '39', '1206', '2512', 'TO-252'],
        'ipc_focus': 'Mạch điều áp AC 220V (60x40mm): Đúng footprint 1206, 2512, TO-252, CBB 400V, 2.54mm, 5.08mm; giữ khe hở cách điện AC/DC dưới Opto FOD410 (IPC-2221).'
    },
    6: {
        'id': 6,
        'code': '06',
        'title': 'Đề 06: Bộ tạo xung PWM dựa trên IC TL494',
        'target_width_mm': 60.0,
        'target_height_mm': 40.0,
        'min_power_trace_mm': 0.4,
        'expected_parts': ['TL494', 'PR1', 'PR2', '10K', '2M', '4.7K', '100nF', '10uF', '10nF', '1206', '3296'],
        'ipc_focus': 'Mạch PWM TL494 (60x40mm): Đúng footprint SMD 1206, SOIC14/16, 3296W, Jumper 2.54mm; tụ C1/C4 đặt sát IC, silkscreen tên chân jumper rõ nét.'
    }
}


def strip_accents(text):
    if not text:
        return ''
    text = str(text).replace('đ', 'd').replace('Đ', 'D')
    nfkd = unicodedata.normalize('NFKD', text)
    return ''.join(c for c in nfkd if not unicodedata.combining(c))


def sanitize_filename(name):
    cleaned = strip_accents(name).strip()
    cleaned = re.sub(r'[^a-zA-Z0-9._-]+', '_', cleaned)
    return cleaned.strip('_') or 'file'


def load_config():
    defaults = {
        'gas_url': '',
        'firebase_url': '',
        'gemini_api_key': '',
        'drive_folder_url': DEFAULT_DRIVE_FOLDER_URL,
        'drive_folder_id': DEFAULT_DRIVE_FOLDER_ID
    }
    if os.path.exists(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, 'r', encoding='utf-8') as f:
                data = json.load(f)
                defaults.update({k: v for k, v in data.items() if v is not None})
        except Exception:
            pass
    return defaults


def save_config(cfg):
    with open(CONFIG_FILE, 'w', encoding='utf-8') as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


def load_index():
    if os.path.exists(INDEX_FILE):
        try:
            with open(INDEX_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception:
            pass
    return {}


def save_index(idx):
    with open(INDEX_FILE, 'w', encoding='utf-8') as f:
        json.dump(idx, f, ensure_ascii=False, indent=2)


# ---------------------------------------------------------
# 1. BoM EXCEL / CSV ANALYZER
# ---------------------------------------------------------
def analyze_bom(file_bytes, filename, exam_meta):
    result = {
        'ok': False,
        'row_count': 0,
        'columns_found': [],
        'has_designator': False,
        'has_value': False,
        'has_footprint': False,
        'has_quantity': False,
        'matched_parts': [],
        'missing_parts': [],
        'preview_rows': [],
        'notes': []
    }
    ext = os.path.splitext(filename.lower())[1]
    rows = []

    try:
        if ext == '.csv':
            text = file_bytes.decode('utf-8-sig', errors='replace')
            reader = csv.reader(io.StringIO(text))
            rows = [r for r in reader if any(str(c).strip() for c in r)]
        elif ext in ('.xlsx', '.xlsm'):
            wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
            ws = wb.active
            for r in ws.iter_rows(values_only=True):
                if any(c is not None and str(c).strip() != '' for c in r):
                    rows.append([str(c).strip() if c is not None else '' for c in r])
        elif ext == '.xls':
            # Thử đọc nếu là HTML/XML/TSV do Altium xuất đuôi .xls cũ
            raw_txt = file_bytes.decode('utf-8', errors='ignore')
            if '<tr' in raw_txt.lower():
                trs = re.findall(r'<tr[^>]*>(.*?)</tr>', raw_txt, re.I | re.S)
                for tr in trs:
                    tds = re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', tr, re.I | re.S)
                    clean_tds = [re.sub(r'<[^>]+>', '', td).strip() for td in tds]
                    if any(clean_tds):
                        rows.append(clean_tds)
            else:
                result['notes'].append('Định dạng .xls nhị phân cũ — khuyến nghị xuất .xlsx hoặc .csv từ Altium Designer.')
                return result
        else:
            result['notes'].append(f'Định dạng BoM ({ext}) chưa được hỗ trợ phân tích sâu.')
            return result
    except Exception as e:
        result['notes'].append(f'Lỗi đọc file BoM: {str(e)}')
        return result

    if not rows:
        result['notes'].append('File BoM rỗng, không tìm thấy bảng dữ liệu linh kiện.')
        return result

    # Tìm dòng tiêu đề (header) trong 10 dòng đầu
    header_idx = 0
    for i, r in enumerate(rows[:10]):
        joined = ' '.join(str(c).lower() for c in r)
        if any(k in joined for k in ['designator', 'comment', 'footprint', 'quantity', 'qty', 'libref', 'value', 'linh kien', 'ky hieu']):
            header_idx = i
            break

    headers = [str(c).strip() for c in rows[header_idx]]
    data_rows = rows[header_idx + 1:]
    result['ok'] = True
    result['columns_found'] = [h for h in headers if h]
    result['row_count'] = len(data_rows)
    result['preview_rows'] = [headers] + data_rows[:12]

    headers_lower = ' | '.join(h.lower() for h in headers)
    result['has_designator'] = any(k in headers_lower for k in ['designator', 'refdes', 'ky hieu', 'ten linh kien'])
    result['has_value'] = any(k in headers_lower for k in ['comment', 'value', 'gia tri', 'part', 'description', 'libref'])
    result['has_footprint'] = any(k in headers_lower for k in ['footprint', 'package', 'kieu chan', 'pcb footprint'])
    result['has_quantity'] = any(k in headers_lower for k in ['quantity', 'qty', 'so luong', 'count'])

    # Đối chiếu linh kiện chuẩn của đề thi
    all_text = '\n'.join(' '.join(str(c) for c in r) for r in data_rows).upper()
    for part in exam_meta.get('expected_parts', []):
        if part.upper() in all_text:
            result['matched_parts'].append(part)
        else:
            result['missing_parts'].append(part)

    return result


# ---------------------------------------------------------
# 2. GERBER & NC DRILL ANALYZER (RS-274X & EXCELLON)
# ---------------------------------------------------------
def classify_gerber_layer(fname):
    low = fname.lower()
    ext = os.path.splitext(low)[1]
    if ext == '.gtl' or 'top_copper' in low or 'toplayer' in low or 'top.gbr' in low or '_gtl' in low:
        return 'Top Copper (GTL)'
    if ext == '.gbl' or 'bottom_copper' in low or 'bottomlayer' in low or 'bot.gbr' in low or '_gbl' in low:
        return 'Bottom Copper (GBL)'
    if ext == '.gts' or 'top_solder' in low or 'topmask' in low or '_gts' in low:
        return 'Top Solder Mask (GTS)'
    if ext == '.gbs' or 'bottom_solder' in low or 'bottommask' in low or '_gbs' in low:
        return 'Bottom Solder Mask (GBS)'
    if ext == '.gto' or 'top_silk' in low or 'topoverlay' in low or '_gto' in low:
        return 'Top Silkscreen (GTO)'
    if ext == '.gbo' or 'bottom_silk' in low or 'bottomoverlay' in low or '_gbo' in low:
        return 'Bottom Silkscreen (GBO)'
    if ext in ('.gko', '.gm1', '.gm2', '.gm3') or 'keepout' in low or 'outline' in low or 'profile' in low or 'mechanical' in low:
        return 'Board Outline / Mechanical (GKO/GM1)'
    if ext in ('.txt', '.drl', '.xln') and ('drill' in low or 'nc' in low or 'round' in low or 'slot' in low or ext in ('.drl', '.xln')):
        return 'NC Drill (Excellon)'
    if ext == '.txt':
        return 'NC Drill / Text'
    if ext in ('.gbr', '.art', '.pho'):
        return 'Gerber Layer (.gbr)'
    return None


def parse_rs274x_metrics(text):
    """Phân tích đơn vị, format tọa độ, độ rộng đường mạch (aperture D01) và kích thước bounding box."""
    unit = 'mm'
    if '%MOIN' in text.upper():
        unit = 'in'
    elif '%MOMM' in text.upper():
        unit = 'mm'

    # Format: %FSLAX24Y24*% hoặc %FSLAX45Y45*%
    x_int, x_dec = 2, 4
    y_int, y_dec = 2, 4
    fs_match = re.search(r'%FS[LT]?[AI]?X(\d)(\d)Y(\d)(\d)', text.upper())
    if fs_match:
        x_int, x_dec = int(fs_match.group(1)), int(fs_match.group(2))
        y_int, y_dec = int(fs_match.group(3)), int(fs_match.group(4))

    to_mm = 25.4 if unit == 'in' else 1.0

    # Parse apertures: %ADD10C,0.254*% hoặc %ADD11R,1.2X1.2*%
    apertures = {}
    for m in re.finditer(r'%ADD(\d+)([CRO]),([0-9.]+)(?:X([0-9.]+))?', text.upper()):
        code = int(m.group(1))
        shape = m.group(2)
        d1 = float(m.group(3)) * to_mm
        apertures[code] = {'shape': shape, 'size_mm': d1}

    cur_d = None
    cur_x = 0.0
    cur_y = 0.0
    min_x, max_x = float('inf'), float('-inf')
    min_y, max_y = float('inf'), float('-inf')
    trace_widths = []

    def parse_coord(val_str, dec):
        if not val_str:
            return None
        sign = -1 if val_str.startswith('-') else 1
        digits = val_str.lstrip('+-')
        return sign * (int(digits) / (10 ** dec)) * to_mm

    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith('%') or line.startswith('G04'):
            continue

        dm = re.search(r'\b(?:G54)?D(\d+)\*', line)
        if dm:
            dnum = int(dm.group(1))
            if dnum >= 10:
                cur_d = dnum

        xm = re.search(r'X([+-]?\d+)', line)
        ym = re.search(r'Y([+-]?\d+)', line)
        opm = re.search(r'D0([123])\*', line)

        if xm:
            cur_x = parse_coord(xm.group(1), x_dec)
        if ym:
            cur_y = parse_coord(ym.group(1), y_dec)

        if xm or ym:
            if cur_x < min_x: min_x = cur_x
            if cur_x > max_x: max_x = cur_x
            if cur_y < min_y: min_y = cur_y
            if cur_y > max_y: max_y = cur_y

        if opm and opm.group(1) == '1' and cur_d in apertures:
            ap = apertures[cur_d]
            if ap['shape'] == 'C' and 0.02 <= ap['size_mm'] <= 15.0:
                trace_widths.append(ap['size_mm'])

    width_mm = round(max_x - min_x, 2) if max_x > min_x and max_x != float('-inf') else None
    height_mm = round(max_y - min_y, 2) if max_y > min_y and max_y != float('-inf') else None
    return {
        'unit': unit,
        'width_mm': width_mm,
        'height_mm': height_mm,
        'trace_widths_mm': trace_widths
    }


def parse_excellon_drill(text):
    unit = 'mm' if 'METRIC' in text.upper() else 'in'
    to_mm = 1.0 if unit == 'mm' else 25.4
    tools = []
    for m in re.finditer(r'T0*(\d+)C([0-9.]+)', text.upper()):
        dia_mm = round(float(m.group(2)) * to_mm, 3)
        if 0.05 <= dia_mm <= 10.0:
            tools.append(dia_mm)
    holes = len(re.findall(r'^X[+-]?\d+Y[+-]?\d+', text, re.M))
    return tools, holes


def analyze_gerber(files_list, exam_meta):
    result = {
        'ok': False,
        'files_found': [],
        'layers_detected': [],
        'board_width_mm': None,
        'board_height_mm': None,
        'size_match': None,
        'min_trace_mm': None,
        'max_trace_mm': None,
        'min_drill_mm': None,
        'drill_count': 0,
        'notes': []
    }

    gerber_blobs = []  # list of (name, bytes)
    for fname, fbytes in files_list:
        low = fname.lower()
        if low.endswith('.zip'):
            try:
                with zipfile.ZipFile(io.BytesIO(fbytes), 'r') as zf:
                    for info in zf.infolist():
                        if not info.is_dir():
                            gerber_blobs.append((os.path.basename(info.filename), zf.read(info.filename)))
            except Exception as e:
                result['notes'].append(f'Không giải nén được file Gerber ZIP ({fname}): {str(e)}')
        else:
            gerber_blobs.append((os.path.basename(fname), fbytes))

    if not gerber_blobs:
        return result

    all_traces = []
    all_drills = []
    total_holes = 0
    outline_dims = None
    copper_dims = []
    layer_set = set()

    for gname, gbytes in gerber_blobs:
        result['files_found'].append(gname)
        layer_type = classify_gerber_layer(gname)
        if not layer_type:
            continue
        layer_set.add(layer_type)
        text = gbytes.decode('latin-1', errors='ignore')

        if 'Drill' in layer_type and ('T0' in text or 'T1' in text or 'METRIC' in text or 'INCH' in text):
            tools, holes = parse_excellon_drill(text)
            all_drills.extend(tools)
            total_holes += holes
        elif '%FS' in text or '%ADD' in text or 'D01*' in text:
            metrics = parse_rs274x_metrics(text)
            if 'Copper' in layer_type:
                all_traces.extend(metrics['trace_widths_mm'])
                if metrics['width_mm'] and metrics['height_mm']:
                    copper_dims.append((metrics['width_mm'], metrics['height_mm']))
            if 'Outline' in layer_type and metrics['width_mm'] and metrics['height_mm']:
                outline_dims = (metrics['width_mm'], metrics['height_mm'])

    result['ok'] = len(result['files_found']) > 0
    result['layers_detected'] = sorted(layer_set)

    chosen_dim = outline_dims or (copper_dims[0] if copper_dims else None)
    if chosen_dim:
        w, h = chosen_dim
        result['board_width_mm'] = w
        result['board_height_mm'] = h
        tw = exam_meta['target_width_mm']
        th = exam_meta['target_height_mm']
        # Cho phép xoay ngang/dọc ±3.0mm
        match_normal = abs(w - tw) <= 3.0 and abs(h - th) <= 3.0
        match_rot = abs(w - th) <= 3.0 and abs(h - tw) <= 3.0
        result['size_match'] = match_normal or match_rot

    if all_traces:
        result['min_trace_mm'] = round(min(all_traces), 3)
        result['max_trace_mm'] = round(max(all_traces), 3)
    if all_drills:
        result['min_drill_mm'] = round(min(all_drills), 3)
    result['drill_count'] = total_holes

    return result


# ---------------------------------------------------------
# 3. ALTIUM PROJECT ANALYZER
# ---------------------------------------------------------
def analyze_project(files_list, student_name, student_id):
    result = {
        'ok': False,
        'files_found': [],
        'has_prjpcb': False,
        'has_schdoc': False,
        'has_pcbdoc': False,
        'naming_ok': False,
        'prj_names': []
    }

    all_names = []
    for fname, fbytes in files_list:
        all_names.append(os.path.basename(fname))
        if fname.lower().endswith('.zip'):
            try:
                with zipfile.ZipFile(io.BytesIO(fbytes), 'r') as zf:
                    for info in zf.infolist():
                        if not info.is_dir():
                            all_names.append(os.path.basename(info.filename))
            except Exception:
                pass

    result['files_found'] = sorted(set(all_names))
    result['ok'] = len(result['files_found']) > 0

    for n in result['files_found']:
        low = n.lower()
        if low.endswith('.prjpcb'):
            result['has_prjpcb'] = True
            result['prj_names'].append(n)
        elif low.endswith('.schdoc'):
            result['has_schdoc'] = True
        elif low.endswith('.pcbdoc'):
            result['has_pcbdoc'] = True

    # Kiểm tra quy tắc "Đặt tên Project là TÊN CỦA SINH VIÊN"
    norm_student = strip_accents(student_name).lower()
    name_tokens = [t for t in re.split(r'\s+', norm_student) if len(t) >= 2]
    id_clean = str(student_id).strip().lower()
    haystack = strip_accents(' '.join(result['files_found'])).lower()

    token_hits = sum(1 for t in name_tokens if t in haystack)
    if (len(name_tokens) > 0 and token_hits >= max(1, len(name_tokens) - 1)) or (id_clean and id_clean in haystack):
        result['naming_ok'] = True

    return result


# ---------------------------------------------------------
# 4. IMAGE SCREENSHOT ANALYZER (SCHEMATIC & LAYOUT)
# ---------------------------------------------------------
def analyze_images(img_files):
    info_list = []
    for fname, fbytes in img_files:
        try:
            im = Image.open(io.BytesIO(fbytes))
            w, h = im.size
            rgb = im.convert('RGB').resize((160, 120))
            pixels = list(rgb.getdata())
            total = len(pixels)
            red_px = sum(1 for r, g, b in pixels if r > 150 and g < 90 and b < 90)
            blue_px = sum(1 for r, g, b in pixels if b > 140 and r < 100 and g < 130)
            dark_px = sum(1 for r, g, b in pixels if r < 45 and g < 45 and b < 45)
            yellow_px = sum(1 for r, g, b in pixels if r > 170 and g > 150 and b < 90)
            info_list.append({
                'filename': fname,
                'width': w,
                'height': h,
                'high_res': (w >= 800 and h >= 450),
                'red_ratio': round(red_px / total, 3),
                'blue_ratio': round(blue_px / total, 3),
                'dark_bg_ratio': round(dark_px / total, 3),
                'yellow_ratio': round(yellow_px / total, 3)
            })
        except Exception:
            info_list.append({'filename': fname, 'width': 0, 'height': 0, 'high_res': False})
    return info_list


# ---------------------------------------------------------
# 5. GEMINI VISION MULTIMODAL AI GRADER (OPTIONAL API KEY)
# ---------------------------------------------------------
def call_gemini_vision(api_key, exam_meta, schematic_imgs, layout_imgs, bom_res, gerber_res, project_res, notes):
    if not api_key:
        return None

    parts = []
    prompt = f"""Bạn là giảng viên chuyên ngành Thiết kế Mạch in (PCB Design - Altium Designer) chấm điểm bài thi thực hành theo các tiêu chuẩn quốc tế:
- IPC-2221 / IPC-2222 (Clearance/Creepage, khoảng cách mép bo, độ rộng dây nguồn & tín hiệu)
- IPC-2152 (Dòng điện và độ rộng đường đồng)
- IPC-7351 (Bố trí linh kiện, footprint, khoảng cách linh kiện)
- IPC-A-610 (Silkscreen không đè lên pad hàn, cực tính linh kiện rõ ràng)
- DFM (Khả năng gia công: góc đi dây 45 độ, không góc nhọn/90 độ, Thermal Relief, Polygon Pour GND).

THÔNG TIN ĐỀ THI:
- Đề: {exam_meta['title']} (Mã đề {exam_meta['code']})
- Kích thước PCB yêu cầu: {exam_meta['target_width_mm']} x {exam_meta['target_height_mm']} mm
- Trọng tâm kỹ thuật đề này: {exam_meta['ipc_focus']}
- Ghi chú của sinh viên: {notes or 'Không có'}

DỮ LIỆU ĐO ĐƯỢC TỪ FILE THẬT:
- BoM Excel: {json.dumps({k: bom_res[k] for k in ['ok', 'row_count', 'columns_found', 'matched_parts', 'missing_parts']}, ensure_ascii=False)}
- Gerber & Drill: {json.dumps({k: gerber_res[k] for k in ['ok', 'layers_detected', 'board_width_mm', 'board_height_mm', 'size_match', 'min_trace_mm', 'max_trace_mm', 'min_drill_mm', 'drill_count']}, ensure_ascii=False)}
- Altium Project: {json.dumps(project_res, ensure_ascii=False)}

Hãy quan sát kỹ CÁC ẢNH CHỤP MÀN HÌNH SƠ ĐỒ NGUYÊN LÝ VÀ LAYOUT PCB đính kèm để đánh giá công tâm theo thang điểm 100 (cũng quy đổi thang 10).
Trả về DUY NHẤT JSON đúng cấu trúc sau (không markdown):
{{
  "vision_schematic_score": <số 0-20>,
  "vision_layout_score": <số 0-25>,
  "checks": [
    {{"standard": "IPC-2221 / Routing", "name": "...", "pass": true/false, "score": "...", "msg": "..."}},
    {{"standard": "IPC-7351 / Placement", "name": "...", "pass": true/false, "score": "...", "msg": "..."}},
    {{"standard": "IPC-A-610 / Silkscreen", "name": "...", "pass": true/false, "score": "...", "msg": "..."}},
    {{"standard": "Schematic Quality", "name": "...", "pass": true/false, "score": "...", "msg": "..."}}
  ],
  "strengths": ["..."],
  "improvements": ["..."],
  "overall_comment": "Nhận xét tổng quan ngắn gọn bằng tiếng Việt"
}}"""
    parts.append({'text': prompt})

    for fname, fbytes in (schematic_imgs[:2] + layout_imgs[:2]):
        mime = 'image/png' if fname.lower().endswith('.png') else 'image/jpeg'
        parts.append({
            'inline_data': {
                'mime_type': mime,
                'data': base64.b64encode(fbytes).decode('ascii')
            }
        })

    url = f'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key.strip()}'
    payload = json.dumps({'contents': [{'parts': parts}]}).encode('utf-8')
    req = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            body = json.loads(resp.read().decode('utf-8'))
            txt = body['candidates'][0]['content']['parts'][0]['text']
            txt = re.sub(r'^```json\s*|\s*```$', '', txt.strip())
            return json.loads(txt)
    except Exception:
        return None


# ---------------------------------------------------------
# 6. UNIFIED IPC AI GRADER
# ---------------------------------------------------------
def compute_ipc_grade(exam_meta, sch_imgs, lay_imgs, bom_res, gerber_res, project_res, notes, gemini_api_key=''):
    checks = []
    strengths = []
    improvements = []
    score = 0.0

    # --- PHẦN A: Cấu trúc Project Altium & Đặt tên (15 điểm) ---
    proj_score = 0
    if project_res['ok']:
        proj_score += 5
        if project_res['has_prjpcb'] and project_res['has_schdoc'] and project_res['has_pcbdoc']:
            proj_score += 6
            checks.append({
                'standard': 'Altium Project',
                'name': 'Đầy đủ file gốc (.PrjPcb, .SchDoc, .PcbDoc)',
                'pass': True,
                'points': '11/11',
                'msg': f"Tìm thấy đủ bộ file thiết kế Altium ({len(project_res['files_found'])} file)."
            })
        else:
            missing_ext = []
            if not project_res['has_prjpcb']: missing_ext.append('.PrjPcb')
            if not project_res['has_schdoc']: missing_ext.append('.SchDoc')
            if not project_res['has_pcbdoc']: missing_ext.append('.PcbDoc')
            proj_score += 2
            checks.append({
                'standard': 'Altium Project',
                'name': 'Cấu trúc file Altium Designer',
                'pass': False,
                'points': '7/11',
                'msg': f"Thiếu file thành phần: {', '.join(missing_ext)}."
            })
            improvements.append(f"Cần đóng gói đầy đủ file {', '.join(missing_ext)} trong thư mục Project nén .zip.")

        if project_res['naming_ok']:
            proj_score += 4
            checks.append({
                'standard': 'Quy chuẩn đặt tên',
                'name': 'Đặt tên Project theo Họ tên / MSSV',
                'pass': True,
                'points': '4/4',
                'msg': 'Tên Project tuân thủ quy định đặt tên của đề thi.'
            })
        else:
            checks.append({
                'standard': 'Quy chuẩn đặt tên',
                'name': 'Đặt tên Project theo Họ tên / MSSV',
                'pass': False,
                'points': '0/4',
                'msg': 'Chưa thấy tên sinh viên/MSSV trong tên file Project (.PrjPcb / .zip).'
            })
            improvements.append('Đặt tên file Project Altium theo đúng Họ và tên sinh viên theo yêu cầu đề thi.')
    else:
        checks.append({
            'standard': 'Altium Project',
            'name': 'File Project gốc Altium',
            'pass': False,
            'points': '0/15',
            'msg': 'Chưa upload file Project Altium.'
        })
        improvements.append('Upload file nén .zip chứa toàn bộ Project Altium Designer.')
    score += proj_score

    # --- PHẦN B: Bảng kê linh kiện BoM Excel (20 điểm) ---
    bom_score = 0
    if bom_res['ok']:
        bom_score += 6
        col_hits = sum([bom_res['has_designator'], bom_res['has_value'], bom_res['has_footprint'], bom_res['has_quantity']])
        bom_score += round((col_hits / 4.0) * 6)

        total_exp = len(exam_meta.get('expected_parts', []))
        matched_cnt = len(bom_res['matched_parts'])
        if total_exp > 0:
            bom_score += round((matched_cnt / total_exp) * 8)
        else:
            bom_score += 8

        bom_pass = (col_hits >= 3 and matched_cnt >= max(1, total_exp - 2))
        checks.append({
            'standard': 'BoM / IPC-2615',
            'name': 'Cấu trúc & Đối chiếu linh kiện BoM Excel',
            'pass': bom_pass,
            'points': f'{bom_score}/20',
            'msg': f"Đọc được {bom_res['row_count']} dòng linh kiện; đủ {col_hits}/4 cột chuẩn (Designator, Comment, Footprint, Qty); khớp {matched_cnt}/{total_exp} từ khóa linh kiện đề {exam_meta['code']}."
        })
        if bom_res['missing_parts']:
            improvements.append(f"Kiểm tra lại BoM các giá trị/linh kiện chưa thấy khớp: {', '.join(bom_res['missing_parts'])}.")
        else:
            strengths.append('Bảng BoM Excel đầy đủ cột chuẩn và khớp linh kiện theo sơ đồ nguyên lý.')
    else:
        checks.append({
            'standard': 'BoM / IPC-2615',
            'name': 'File Excel BoM',
            'pass': False,
            'points': '0/20',
            'msg': 'Chưa có file BoM Excel hợp lệ (.xlsx / .csv).'
        })
        improvements.append('Xuất file BoM từ Altium (Reports -> Bill of Materials) định dạng .xlsx có đủ Designator, Comment, Footprint, Quantity.')
    score += bom_score

    # --- PHẦN C: Gerber & NC Drill theo chuẩn IPC-2221 / DFM (30 điểm) ---
    gerber_score = 0
    if gerber_res['ok']:
        gerber_score += 6
        layers = gerber_res['layers_detected']
        has_copper = any('Copper' in l for l in layers)
        has_mask = any('Mask' in l for l in layers)
        has_silk = any('Silkscreen' in l for l in layers)
        has_outline = any('Outline' in l for l in layers)
        has_drill = any('Drill' in l for l in layers)

        layer_pts = sum([4 if has_copper else 0, 2 if has_mask else 0, 2 if has_silk else 0, 3 if has_outline else 0, 3 if has_drill else 0])
        gerber_score += min(10, round(layer_pts * 10 / 14))

        checks.append({
            'standard': 'DFM / Gerber RS-274X',
            'name': 'Bộ lớp sản xuất Gerber & NC Drill',
            'pass': len(layers) >= 5,
            'points': f'{min(16, gerber_score)}/16',
            'msg': f"Phát hiện {len(layers)} lớp: {', '.join(layers) if layers else 'chưa chuẩn hóa tên lớp'}."
        })

        # Kiểm tra kích thước bo mạch theo đề thi
        if gerber_res['board_width_mm'] and gerber_res['board_height_mm']:
            w, h = gerber_res['board_width_mm'], gerber_res['board_height_mm']
            tw, th = exam_meta['target_width_mm'], exam_meta['target_height_mm']
            if gerber_res['size_match']:
                gerber_score += 7
                checks.append({
                    'standard': 'IPC-2221 / Kích thước PCB',
                    'name': f'Kích thước bo mạch ({tw:.0f}×{th:.0f} mm)',
                    'pass': True,
                    'points': '7/7',
                    'msg': f'Đo từ Gerber đạt {w} × {h} mm — khớp chuẩn kích thước đề bài.'
                })
                strengths.append(f'Kích thước mạch in ({w}×{h} mm) đúng chính xác yêu cầu đề thi.')
            else:
                gerber_score += 2
                checks.append({
                    'standard': 'IPC-2221 / Kích thước PCB',
                    'name': f'Kích thước bo mạch ({tw:.0f}×{th:.0f} mm)',
                    'pass': False,
                    'points': '2/7',
                    'msg': f'Đo từ Gerber là {w} × {h} mm, lệch so với yêu cầu {tw:.0f} × {th:.0f} mm.'
                })
                improvements.append(f'Điều chỉnh Board Shape / Keep-Out Layer đúng kích thước {tw:.0f}×{th:.0f} mm.')
        else:
            gerber_score += 2
            checks.append({
                'standard': 'IPC-2221 / Kích thước PCB',
                'name': 'Đo kích thước từ lớp Outline/Keep-Out',
                'pass': False,
                'points': '2/7',
                'msg': 'Không trích xuất được đường bao từ Gerber Outline/Mechanical.'
            })

        # Kiểm tra độ rộng đường mạch (IPC-2152 / DFM >= 0.15mm = 6mil) & lỗ khoan (>= 0.3mm)
        trace_pts = 0
        trace_msgs = []
        if gerber_res['min_trace_mm'] is not None:
            min_t = gerber_res['min_trace_mm']
            max_t = gerber_res['max_trace_mm']
            if min_t >= 0.15:
                trace_pts += 4
                trace_msgs.append(f'Min trace = {min_t} mm ({round(min_t/0.0254,1)} mil) đạt chuẩn DFM ≥ 6 mil')
            else:
                trace_pts += 1
                trace_msgs.append(f'Min trace = {min_t} mm (< 6 mil) hơi mảnh theo DFM')
                improvements.append('Tăng độ rộng đường mạch tối thiểu lên ≥ 0.25mm (10 mil) cho tín hiệu và ≥ 1.0–2.0mm cho nguồn.')

            if max_t >= exam_meta['min_power_trace_mm'] * 0.8:
                trace_pts += 2
                trace_msgs.append(f'Max trace = {max_t} mm phù hợp đường nguồn/công suất')
            else:
                trace_msgs.append(f'Max trace = {max_t} mm (khuyến nghị đường nguồn ≥ {exam_meta["min_power_trace_mm"]} mm theo IPC-2152)')
        else:
            trace_pts += 2
            trace_msgs.append('Chưa đọc được độ rộng nét vẽ D01 từ Gerber')

        if gerber_res['min_drill_mm'] is not None:
            if gerber_res['min_drill_mm'] >= 0.3:
                trace_pts += 1
                trace_msgs.append(f"Lỗ khoan nhỏ nhất {gerber_res['min_drill_mm']} mm (≥ 0.3 mm chuẩn nhà máy)")
            else:
                trace_msgs.append(f"Lỗ khoan {gerber_res['min_drill_mm']} mm nhỏ hơn 0.3 mm")

        gerber_score += min(7, trace_pts)
        checks.append({
            'standard': 'IPC-2152 / DFM Trace & Drill',
            'name': 'Độ rộng đường đồng & Lỗ khoan NC Drill',
            'pass': trace_pts >= 5,
            'points': f'{min(7, trace_pts)}/7',
            'msg': '; '.join(trace_msgs)
        })
    else:
        checks.append({
            'standard': 'DFM / Gerber RS-274X',
            'name': 'File xuất sản xuất Gerber & NC Drill',
            'pass': False,
            'points': '0/30',
            'msg': 'Chưa upload file Gerber (.zip hoặc các file .gtl, .gbl, .gko, .txt).'
        })
        improvements.append('Xuất đủ bộ Gerber Files & NC Drill Files từ Altium (File -> Fabrication Outputs) và nén .zip.')
    score += gerber_score

    # --- PHẦN D: Đánh giá Hình ảnh Schematic & PCB Layout theo IPC (35 điểm) ---
    sch_info = analyze_images(sch_imgs)
    lay_info = analyze_images(lay_imgs)

    vision_result = None
    if gemini_api_key and (sch_imgs or lay_imgs):
        vision_result = call_gemini_vision(
            gemini_api_key, exam_meta, sch_imgs, lay_imgs, bom_res, gerber_res, project_res, notes
        )

    if vision_result:
        v_sch = min(15, max(0, float(vision_result.get('vision_schematic_score', 12)) * 15 / 20))
        v_lay = min(20, max(0, float(vision_result.get('vision_layout_score', 16)) * 20 / 25))
        score += round(v_sch + v_lay, 1)
        for vc in vision_result.get('checks', []):
            checks.append({
                'standard': vc.get('standard', 'Đánh giá hình ảnh IPC'),
                'name': vc.get('name', 'Kiểm tra trực quan IPC'),
                'pass': bool(vc.get('pass', True)),
                'points': str(vc.get('score', 'IPC')),
                'msg': vc.get('msg', '')
            })
        strengths.extend(vision_result.get('strengths', []))
        improvements.extend(vision_result.get('improvements', []))
        ai_mode = 'Đánh giá trực quan hình ảnh + Phân tích file kỹ thuật IPC'
        ai_summary = vision_result.get('overall_comment', '')
    else:
        # Local image analysis + IPC heuristic scoring (35 điểm: 15 Schematic + 20 Layout)
        img_score = 0
        if sch_info:
            hi = any(i.get('high_res') for i in sch_info)
            pts = 13 if hi else 10
            img_score += pts
            checks.append({
                'standard': 'Schematic Capture',
                'name': 'Ảnh chụp Sơ đồ nguyên lý',
                'pass': hi,
                'points': f'{pts}/15',
                'msg': f"Đã tải {len(sch_info)} ảnh ({sch_info[0]['width']}×{sch_info[0]['height']} px) — {'độ phân giải rõ nét' if hi else 'độ phân giải hơi thấp, nên chụp toàn màn hình ≥ 1000px'}."
            })
        else:
            checks.append({
                'standard': 'Schematic Capture',
                'name': 'Ảnh chụp Sơ đồ nguyên lý',
                'pass': False,
                'points': '0/15',
                'msg': 'Chưa upload ảnh cắt màn hình sơ đồ nguyên lý.'
            })
            improvements.append('Chụp ảnh màn hình sơ đồ nguyên lý từ Altium (.SchDoc) rõ đầy đủ linh kiện và net label.')

        if lay_info:
            hi = any(i.get('high_res') for i in lay_info)
            has_layers = any((i.get('red_ratio', 0) > 0.01 or i.get('blue_ratio', 0) > 0.01) for i in lay_info)
            pts = 15 + (3 if hi else 1) + (2 if has_layers else 0)
            pts = min(20, pts)
            img_score += pts
            checks.append({
                'standard': 'IPC-2221 / IPC-7351 Layout',
                'name': 'Ảnh chụp PCB Layout 2D/3D',
                'pass': hi,
                'points': f'{pts}/20',
                'msg': f"Đã tải {len(lay_info)} ảnh ({lay_info[0]['width']}×{lay_info[0]['height']} px); {'nhận diện rõ màu lớp đồng Top/Bottom đặc trưng Altium' if has_layers else 'đã tiếp nhận ảnh Layout'}."
            })
            strengths.append(f"Lưu ý kiểm tra trọng tâm IPC cho đề {exam_meta['code']}: {exam_meta['ipc_focus']}")
        else:
            checks.append({
                'standard': 'IPC-2221 / IPC-7351 Layout',
                'name': 'Ảnh chụp PCB Layout',
                'pass': False,
                'points': '0/20',
                'msg': 'Chưa upload ảnh cắt màn hình PCB Layout.'
            })
            improvements.append('Chụp ảnh màn hình PCB Layout (.PcbDoc) thể hiện rõ Top/Bottom Layer, Polygon Pour và Silkscreen.')

        score += img_score
        ai_mode = 'Phân tích Kỹ thuật Tự động (Gerber / BoM / Project / Chuẩn IPC)'
        ai_summary = ''

    final_score_100 = round(min(100.0, max(0.0, score)), 1)
    final_score_10 = round(final_score_100 / 10.0, 2)
    is_pass = final_score_100 >= 50.0

    if not ai_summary:
        if final_score_100 >= 85:
            ai_summary = f'Xuất sắc ({final_score_10}/10)! Hồ sơ thiết kế đầy đủ, đạt chuẩn kích thước, BoM, Gerber và các quy tắc IPC.'
        elif final_score_100 >= 70:
            ai_summary = f'Khá tốt ({final_score_10}/10)! Bài thiết kế đáp ứng các tiêu chuẩn cơ bản, xem mục khuyến nghị để tối ưu thêm theo IPC.'
        elif final_score_100 >= 50:
            ai_summary = f'Đạt mức tối thiểu ({final_score_10}/10). Cần bổ sung/hoàn thiện các mục còn thiếu bên dưới.'
        else:
            ai_summary = f'Chưa đạt ({final_score_10}/10). Thiếu nhiều file bắt buộc hoặc sai lệch thông số kỹ thuật.'

    return {
        'score_100': final_score_100,
        'score_10': final_score_10,
        'isPass': is_pass,
        'status': 'ĐẠT' if is_pass else 'CẦN BỔ SUNG',
        'ai_mode': ai_mode,
        'summary': ai_summary,
        'checks': checks,
        'strengths': list(dict.fromkeys(strengths)),
        'improvements': list(dict.fromkeys(improvements)),
        'metrics': {
            'bom': {k: bom_res[k] for k in ['ok', 'row_count', 'columns_found', 'matched_parts', 'missing_parts', 'preview_rows']},
            'gerber': gerber_res,
            'project': project_res,
            'schematic_images': sch_info,
            'layout_images': lay_info
        }
    }


@app.route('/')
def home():
    return send_from_directory(BASE_DIR, 'index.html')


@app.route('/api/health', methods=['GET'])
def health():
    cfg = load_config()
    return jsonify({
        'status': 'ok',
        'course_code': COURSE_CODE,
        'course_name': COURSE_NAME,
        'has_gas_url': bool(cfg.get('gas_url')),
        'has_gemini_key': bool(cfg.get('gemini_api_key'))
    })


@app.route('/api/config', methods=['GET', 'POST'])
def handle_config():
    cfg = load_config()
    if request.method == 'GET':
        safe = dict(cfg)
        if safe.get('gemini_api_key'):
            safe['gemini_api_key_masked'] = safe['gemini_api_key'][:6] + '...' + safe['gemini_api_key'][-4:]
        else:
            safe['gemini_api_key_masked'] = ''
        safe.pop('gemini_api_key', None)
        return jsonify(safe)

    data = request.get_json(silent=True) or {}
    for k in ['gas_url', 'firebase_url', 'gemini_api_key']:
        if k in data:
            cfg[k] = str(data[k]).strip()
    save_config(cfg)
    return jsonify({'status': 'ok', 'message': 'Đã lưu cấu hình hệ thống.'})


@app.route('/api/submit', methods=['POST'])
def submit_exam():
    student_name = (request.form.get('student_name') or '').strip()
    student_id = (request.form.get('student_id') or '').strip()
    student_class = (request.form.get('student_class') or '').strip()
    exam_id = int(request.form.get('exam_id') or 1)
    notes = (request.form.get('notes') or '').strip()
    drive_folder_url = (request.form.get('drive_folder_url') or '').strip()

    if not student_name or not student_id:
        return jsonify({'status': 'error', 'message': 'Thiếu Họ và tên hoặc Mã sinh viên.'}), 400

    exam_meta = EXAMS_META.get(exam_id, EXAMS_META[1])
    cfg = load_config()
    gemini_key = (request.form.get('gemini_api_key') or cfg.get('gemini_api_key') or '').strip()

    folder_slug = f"{sanitize_filename(student_name)}_{sanitize_filename(student_id)}"
    exam_folder_name = f"De_{exam_id:02d}_MaDe_{exam_meta['code']}"
    target_dir = os.path.join(SUBMISSIONS_DIR, folder_slug, exam_folder_name)
    os.makedirs(target_dir, exist_ok=True)

    def read_and_save_files(field_name, prefix):
        out = []
        saved = []
        for f in request.files.getlist(field_name):
            if not f or not f.filename:
                continue
            raw = f.read()
            orig_name = os.path.basename(f.filename)
            safe_name = f"{prefix}_{sanitize_filename(orig_name)}"
            with open(os.path.join(target_dir, safe_name), 'wb') as fp:
                fp.write(raw)
            out.append((orig_name, raw))
            saved.append({
                'orig_name': orig_name,
                'saved_name': safe_name,
                'size_kb': round(len(raw) / 1024, 1),
                'rel_path': f"{folder_slug}/{exam_folder_name}/{safe_name}"
            })
        return out, saved

    sch_files, sch_saved = read_and_save_files('schematic_img', '01_Schematic')
    lay_files, lay_saved = read_and_save_files('layout_img', '02_Layout')
    bom_files, bom_saved = read_and_save_files('bom_file', '03_BoM')
    gerber_files, gerber_saved = read_and_save_files('gerber_file', '04_Gerber')
    proj_files, proj_saved = read_and_save_files('project_file', '05_Project')

    bom_res = analyze_bom(bom_files[0][1], bom_files[0][0], exam_meta) if bom_files else {
        'ok': False, 'row_count': 0, 'columns_found': [], 'has_designator': False,
        'has_value': False, 'has_footprint': False, 'has_quantity': False,
        'matched_parts': [], 'missing_parts': exam_meta['expected_parts'], 'preview_rows': [], 'notes': []
    }
    gerber_res = analyze_gerber(gerber_files, exam_meta)
    project_res = analyze_project(proj_files, student_name, student_id)

    grade = compute_ipc_grade(
        exam_meta, sch_files, lay_files, bom_res, gerber_res, project_res, notes, gemini_key
    )

    sub_id = f"{sanitize_filename(student_id)}_de{exam_id:02d}"
    record = {
        'submission_id': sub_id,
        'student_name': student_name,
        'student_id': student_id,
        'student_class': student_class or '7090324',
        'course_code': COURSE_CODE,
        'exam_id': exam_id,
        'exam_code': exam_meta['code'],
        'exam_title': exam_meta['title'],
        'notes': notes,
        'submitted_at': datetime.datetime.now().isoformat(),
        'local_folder': target_dir,
        'drive_folder_url': drive_folder_url or DEFAULT_DRIVE_FOLDER_URL,
        'files': {
            'schematic': sch_saved,
            'layout': lay_saved,
            'bom': bom_saved,
            'gerber': gerber_saved,
            'project': proj_saved
        },
        'grade': grade
    }

    with open(os.path.join(target_dir, '06_Ket_Qua_IPC.json'), 'w', encoding='utf-8') as f:
        json.dump(record, f, ensure_ascii=False, indent=2)

    idx = load_index()
    idx[sub_id] = record
    save_index(idx)

    return jsonify({'status': 'ok', 'record': record})


@app.route('/api/update-drive-link', methods=['POST'])
def update_drive_link():
    data = request.get_json(silent=True) or {}
    sub_id = data.get('submission_id')
    drive_url = data.get('drive_folder_url')
    if not sub_id or not drive_url:
        return jsonify({'status': 'error', 'message': 'Thiếu submission_id hoặc drive_folder_url'}), 400
    idx = load_index()
    if sub_id in idx:
        idx[sub_id]['drive_folder_url'] = drive_url
        save_index(idx)
        return jsonify({'status': 'ok'})
    return jsonify({'status': 'error', 'message': 'Không tìm thấy bài nộp'}), 404


@app.route('/api/submissions', methods=['GET'])
def list_submissions():
    idx = load_index()
    items = sorted(idx.values(), key=lambda x: x.get('submitted_at', ''), reverse=True)
    return jsonify({'status': 'ok', 'submissions': items})


@app.route('/api/submissions/clear', methods=['POST'])
def clear_submissions():
    save_index({})
    return jsonify({'status': 'ok'})


@app.route('/api/regrade/<sub_id>', methods=['POST'])
def regrade_submission(sub_id):
    idx = load_index()
    rec = idx.get(sub_id)
    if not rec:
        return jsonify({'status': 'error', 'message': 'Không tìm thấy bài nộp'}), 404

    data = request.get_json(silent=True) or {}
    cfg = load_config()
    gemini_key = (data.get('gemini_api_key') or cfg.get('gemini_api_key') or '').strip()
    exam_id = int(rec.get('exam_id', 1))
    exam_meta = EXAMS_META.get(exam_id, EXAMS_META[1])
    target_dir = rec.get('local_folder') or SUBMISSIONS_DIR

    def load_saved(cat_key):
        out = []
        for item in rec.get('files', {}).get(cat_key, []):
            fp = os.path.join(SUBMISSIONS_DIR, item.get('rel_path', ''))
            if os.path.exists(fp):
                with open(fp, 'rb') as f:
                    out.append((item.get('orig_name', os.path.basename(fp)), f.read()))
        return out

    sch_files = load_saved('schematic')
    lay_files = load_saved('layout')
    bom_files = load_saved('bom')
    gerber_files = load_saved('gerber')
    proj_files = load_saved('project')

    bom_res = analyze_bom(bom_files[0][1], bom_files[0][0], exam_meta) if bom_files else {
        'ok': False, 'row_count': 0, 'columns_found': [], 'has_designator': False,
        'has_value': False, 'has_footprint': False, 'has_quantity': False,
        'matched_parts': [], 'missing_parts': exam_meta['expected_parts'], 'preview_rows': [], 'notes': []
    }
    gerber_res = analyze_gerber(gerber_files, exam_meta)
    project_res = analyze_project(proj_files, rec.get('student_name', ''), rec.get('student_id', ''))

    grade = compute_ipc_grade(
        exam_meta, sch_files, lay_files, bom_res, gerber_res, project_res, rec.get('notes', ''), gemini_key
    )
    rec['grade'] = grade
    idx[sub_id] = rec
    save_index(idx)
    if os.path.isdir(target_dir):
        with open(os.path.join(target_dir, '06_Ket_Qua_IPC.json'), 'w', encoding='utf-8') as f:
            json.dump(rec, f, ensure_ascii=False, indent=2)
    return jsonify({'status': 'ok', 'record': rec})


@app.route('/api/submissions/file/<path:rel_path>')
def serve_submission_file(rel_path):
    safe_root = os.path.abspath(SUBMISSIONS_DIR)
    target = os.path.abspath(os.path.join(safe_root, rel_path))
    if not target.startswith(safe_root) or not os.path.exists(target):
        abort(404)
    return send_from_directory(os.path.dirname(target), os.path.basename(target))


if __name__ == '__main__':
    print('=================================================================')
    print('  7090324 - KIEM TRA THUC HANH THIET KE MACH IN')
    print('  Truy cap: http://localhost:5000')
    print('=================================================================')
    app.run(debug=True, host='0.0.0.0', port=5000)
