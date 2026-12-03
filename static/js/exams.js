/**
 * DANH SÁCH 6 ĐỀ THI GIỮA KỲ MỚI NHẤT - HỌC PHẦN 7090324 - THIẾT KẾ MẠCH IN
 * Trích xuất chính xác từ 7090324_Giua ki_PCB_01.doc -> 06.doc (150 phút)
 */

const COURSE_INFO = {
    code: '7090324',
    name: 'Thiết kế mạch in',
    displayLabel: '7090324 - Thiết kế mạch in',
    school: 'Trường Đại Học Mỏ - Địa Chất',
    faculty: 'Khoa Cơ - Điện | Bộ môn Kỹ thuật Điện - Điện tử',
    lecturer: 'ThS. Nguyễn Tiến Sỹ',
    driveFolderId: '1skEPjSOQSnhoEoO1HF1t1QeWq1Q_lfgt',
    driveFolderUrl: 'https://drive.google.com/drive/folders/1skEPjSOQSnhoEoO1HF1t1QeWq1Q_lfgt?usp=sharing'
};

const PCB_EXAMS = [
    {
        id: 1,
        code: '01',
        shortName: 'Đề 01: Nguồn xung LM2596',
        title: 'Đề 01: Mạch nguồn xung hạ áp (LM2596 - 3.0 A)',
        source: 'LM2596 - 3.0 A, Step-Down Switching Regulator',
        duration: '150 phút',
        targetWidthMm: 60,
        targetHeightMm: 40,
        minPowerTraceMm: 1.0,
        schematicImg: 'static/images/exams/de_01_schematic.png',
        sizeImg: 'static/images/exams/de_01_size.png',
        refImg: 'static/images/exams/de_01_ref.jpg',
        footprintSpecs: [
            { part: 'Các điện trở', fp: 'SMD 0805' },
            { part: 'LM2596', fp: 'SMD TO263-5' },
            { part: 'Diode D1 (1N5822)', fp: 'DO-214AC' },
            { part: 'Vin và Vout', fp: 'Cầu đấu 5.08mm' },
            { part: 'Cuộn cảm L1, L2', fp: 'CDRH127 12×12×7mm' },
            { part: 'Biến trở vi chỉnh R2', fp: '3296W' }
        ],
        expectedParts: ['LM2596', '1N5822', '33', '100', '220', '1.21', '50', '0805', 'TO263'],
        expectedPartLabels: [
            'IC LM2596-Adj (Footprint: SMD TO263-5)',
            'Diode D1 1N5822 (Footprint: DO-214AC)',
            'Cuộn cảm L1 33µH & L2 20µH (Footprint: CDRH127 12×12×7mm)',
            'Tụ lọc Cin 100µF, Cout 220µF, C1 100µF',
            'Điện trở R1 1.21k (SMD 0805) & Biến trở R2 50k (3296W)',
            'Ngõ vào Vin & Ngõ ra Vout (Cầu đấu 5.08mm)'
        ],
        constraints: [
            'Kích thước PCB: 60 mm × 40 mm.',
            'Đặt tên Project Altium là TÊN CỦA SINH VIÊN (Ví dụ: NguyenVanBach.PrjPcb).',
            'Sử dụng đúng kiểu chân (Footprint) trong bảng ràng buộc: SMD 0805, TO263-5, DO-214AC, CDRH127, 3296W, Cầu đấu 5.08mm.',
            'Dòng tải 3.0A: đường nguồn VIN, SW, VOUT, GND cần độ rộng ≥ 1.2–2.0 mm hoặc phủ đồng (IPC-2152).',
            'Tụ Cin, D1 và L1 đặt sát chân IC LM2596; đường Feedback (pin 4) tránh xa cuộn cảm L1 và node SW.'
        ],
        ipcFocus: 'Mạch nguồn xung 3A (IPC-2152 & IPC-2221): đúng footprint SMD TO263-5/CDRH127/0805, đường nguồn rộng, vòng switching gọn.'
    },
    {
        id: 2,
        code: '02',
        shortName: 'Đề 02: 2 MOSFET AOD4184',
        title: 'Đề 02: Module điều khiển 2 MOSFET song song (AOD4184)',
        source: 'High-Power Dual MOSFET Switch Module - ProtoSupplies',
        duration: '150 phút',
        targetWidthMm: 68,
        targetHeightMm: 30,
        minPowerTraceMm: 1.2,
        schematicImg: 'static/images/exams/de_02_schematic.png',
        sizeImg: 'static/images/exams/de_02_size.png',
        refImg: 'static/images/exams/de_02_ref.png',
        footprintSpecs: [
            { part: 'Điện trở, tụ điện, LED', fp: 'SMD 0805' },
            { part: 'J1 (TRIG/PWM, GND)', fp: 'Jumper 2.54mm' },
            { part: 'MOSFET Q1, Q2', fp: 'AOD4184 kiểu TO-252' },
            { part: 'Vin và Load', fp: 'Cầu đấu 5.08mm' }
        ],
        expectedParts: ['AOD4184', '100', '10K', '1.8K', '0805', 'TO-252'],
        expectedPartLabels: [
            '2 MOSFET Q1, Q2 AOD4184A (Footprint: TO-252)',
            'Điện trở R3 (100R), R1 (10K), R2 (1.8K) & LED2 (Footprint: SMD 0805)',
            'Header J1 (Footprint: Jumper 2.54mm)',
            'Ngõ vào Vin & Ngõ ra Load (Footprint: Cầu đấu 5.08mm)'
        ],
        constraints: [
            'Kích thước PCB: 68 mm × 30 mm.',
            'Đặt tên Project Altium là TÊN CỦA SINH VIÊN.',
            'Đúng kiểu chân: Điện trở/Tụ/LED (SMD 0805), MOSFET AOD4184 (TO-252), J1 (Jumper 2.54mm), Vin & Load (Cầu đấu 5.08mm).',
            'Phủ đồng dày (Polygon Pour) cho vùng Drain/Source chịu dòng lớn (OUT-, GND, VIN+) và thêm Thermal Via tản nhiệt dưới Tab TO-252.',
            'Đường kích Gate từ R3 đến Q1 và Q2 đi đối xứng; tách biệt khối công suất với header J1.'
        ],
        ipcFocus: 'Module 2 MOSFET song song (68×30mm): đúng footprint TO-252 & 0805, phủ đồng dòng lớn, tản nhiệt Tab MOSFET.'
    },
    {
        id: 3,
        code: '03',
        shortName: 'Đề 03: Rơle thời gian NE555',
        title: 'Đề 03: Rơle thời gian dùng IC NE555 và Rơle 5V/10A',
        source: 'NE555 0-10S Delay Timer Relay Module - Codrey Electronics',
        duration: '150 phút',
        targetWidthMm: 68,
        targetHeightMm: 30,
        minPowerTraceMm: 2.0,
        schematicImg: 'static/images/exams/de_03_schematic.png',
        sizeImg: 'static/images/exams/de_03_size.png',
        refImg: 'static/images/exams/de_03_ref.jpg',
        footprintSpecs: [
            { part: 'Điện trở, tụ điện, LED', fp: 'SMD 0805' },
            { part: 'Biến trở vi chỉnh R1', fp: '3296W' },
            { part: 'IC NE555', fp: 'SOP-8' },
            { part: 'P1, P2', fp: 'Cầu đấu 5.08 mm' },
            { part: 'Transistor T1 (S8050)', fp: 'SOT-23' },
            { part: 'Rơ le K1', fp: 'SRD-05VDC-SL-C' }
        ],
        expectedParts: ['NE555', 'S8050', '1N4148', '100', '0.1', '1K', '0805', 'SOP-8', 'SOT-23', 'SRD'],
        expectedPartLabels: [
            'IC NE555 (Footprint: SOP-8)',
            'Rơle 5V/10A K1 (Footprint: SRD-05VDC-SL-C)',
            'Transistor T1 S8050 (Footprint: SOT-23) & Diode D1 1N4148',
            'Điện trở R5 (1K), R9 (1K), Tụ C1 (100µF), C2 (0.1µF), LED1, LED5 (SMD 0805)',
            'Biến trở vi chỉnh R1 (Footprint: 3296W)',
            'Cầu đấu P1, P2 (Footprint: Cầu đấu 5.08 mm)'
        ],
        constraints: [
            'Kích thước PCB: 68 mm × 30 mm.',
            'Đặt tên Project Altium là TÊN CỦA SINH VIÊN.',
            'Đúng kiểu chân: IC NE555 (SOP-8), T1 (SOT-23), Rơle (SRD-05VDC-SL-C), R/C/LED (SMD 0805), Biến trở (3296W), P1/P2 (Cầu đấu 5.08mm).',
            'AN TOÀN ĐIỆN ÁP CAO (IPC-2221): Khe hở cách điện giữa tiếp điểm tải Rơle 10A (P1-K1) và mạch điều khiển 5V (NE555) tối thiểu ≥ 2.0 mm.',
            'Đường đồng nối tiếp điểm Rơle (NO/COM/NC ra P1) chịu dòng 10A phải rộng ≥ 2.5–3.5 mm hoặc Polygon Pour.'
        ],
        ipcFocus: 'Mạch Rơle NE555 (68×30mm): đúng footprint SOP-8/SOT-23/SRD-05VDC-SL-C, cách ly tiếp điểm 10A và đường đồng tải lớn.'
    },
    {
        id: 4,
        code: '04',
        shortName: 'Đề 04: Mạch nửa cầu LM5104',
        title: 'Đề 04: Mạch nửa cầu (Half Bridge) sử dụng IC LM5104',
        source: 'Half-Bridge Driver Module using LM5104',
        duration: '150 phút',
        targetWidthMm: 60,
        targetHeightMm: 40,
        minPowerTraceMm: 1.2,
        schematicImg: 'static/images/exams/de_04_schematic.png',
        sizeImg: 'static/images/exams/de_04_size.png',
        refImg: 'static/images/exams/de_04_ref.png',
        footprintSpecs: [
            { part: 'Các điện trở, tụ điện, LED', fp: 'SMD 1206' },
            { part: 'Q1, Q2', fp: 'FDD86369 hoặc AOD2810 (TO-252)' },
            { part: 'Diode D2, D3 (1N4148)', fp: 'SOT-80' },
            { part: 'CN3', fp: 'Jumper 2.54 mm' },
            { part: 'Tụ C2 (220µF/50V), C4 (47µF/35V)', fp: 'Tụ nhôm SMD' },
            { part: 'CN1, CN2', fp: 'Cầu đấu 5.08 mm' }
        ],
        expectedParts: ['LM5104', 'FDD86369', '1N4148', '2.2K', '10E', '47K', '100nF', '220uF', '47uF', '1206', 'TO-252'],
        expectedPartLabels: [
            'IC Driver nửa cầu U1 (LM5104)',
            '2 MOSFET Q1, Q2 FDD86369 / AOD2810 (Footprint: TO-252)',
            'Diode D2, D3 1N4148 (Footprint: SOT-80)',
            'Tụ nhôm SMD C2 (220µF/50V), C4 (47µF/35V)',
            'R1 (2.2K), R2,R3 (10E), R4 (47K), C1,C3,C5 (100nF), LED D1 (Footprint: SMD 1206)',
            'CN3 (Jumper 2.54mm), CN1 & CN2 (Cầu đấu 5.08mm)'
        ],
        constraints: [
            'Kích thước PCB: 60 mm × 40 mm.',
            'Đặt tên Project Altium là TÊN CỦA SINH VIÊN.',
            'Đúng kiểu chân: R/C/LED (SMD 1206), Q1/Q2 (TO-252), Diode 4148 (SOT-80), C2/C4 (Tụ nhôm SMD), CN3 (Jumper 2.54mm), CN1/CN2 (Cầu đấu 5.08mm).',
            'Tụ Bootstrap C5 (100nF) đặt sát chân HB (2) và HS (4) của LM5104; tụ decoupling C3 đặt sát chân VDD (1) và VSS (7).',
            'Đường mạch công suất (+DC, OP, GD) nối Q1, Q2, CN1, CN2 dùng đường đồng bản rộng hoặc Polygon Pour; đường kích Gate HO/LO ngắn, tránh nhiễu.'
        ],
        ipcFocus: 'Mạch nửa cầu LM5104 (60×40mm): đúng footprint SMD 1206/TO-252/SOT-80/Tụ nhôm SMD, tối ưu mạch Bootstrap & đường công suất.'
    },
    {
        id: 5,
        code: '05',
        shortName: 'Đề 05: Điều áp xoay chiều Triac',
        title: 'Đề 05: Mạch điều áp xoay chiều dùng Triac (FOD410 & BT137S)',
        source: 'Dual AC Triac Dimmer / Switch with Opto-coupler FOD410',
        duration: '150 phút',
        targetWidthMm: 60,
        targetHeightMm: 40,
        minPowerTraceMm: 1.5,
        schematicImg: 'static/images/exams/de_05_schematic.png',
        sizeImg: 'static/images/exams/de_05_size.png',
        refImg: 'static/images/exams/de_05_ref.png',
        footprintSpecs: [
            { part: 'R1, R3, R4, R5, R7, R8', fp: 'Trở dán 1206' },
            { part: 'Triac Q1, Q2', fp: 'BT137S-600E kiểu chân TO-252' },
            { part: 'R2, R6 (39E)', fp: 'Trở dán 2512' },
            { part: 'CN3 (Trigger In)', fp: 'Jumper 2.54 mm' },
            { part: 'C1, C2', fp: 'Tụ CBB 400V 104 (hoặc VJ2220)' },
            { part: 'CN1, CN2, CN4', fp: 'Cầu đấu 5.08 mm' }
        ],
        expectedParts: ['FOD410', 'BT137', '360', '470', '330', '39', '1206', '2512', 'TO-252'],
        expectedPartLabels: [
            '2 Opto-Triac U1, U2 (FOD410)',
            '2 Triac công suất Q1, Q2 BT137S-600E / MAC4DHM (Footprint: TO-252)',
            'R1,R5 (360E), R3,R7 (470E), R4,R8 (330E) (Footprint: Trở dán 1206)',
            'R2, R6 (39E) (Footprint: Trở dán 2512) & Tụ Snubber C1, C2 (CBB 400V 104)',
            'CN3 & J1 (Jumper 2.54mm), CN1/CN2/CN4 (Cầu đấu 5.08mm)'
        ],
        constraints: [
            'Kích thước PCB: 60 mm × 40 mm.',
            'Đặt tên Project Altium là TÊN CỦA SINH VIÊN.',
            'Đúng kiểu chân: R1,R3,R4,R5,R7,R8 (1206), R2,R6 (2512), Q1/Q2 (TO-252), C1/C2 (CBB 400V 104), CN3 (2.54mm), CN1/CN2/CN4 (5.08mm).',
            'CÁCH LY CAO ÁP AC 220V (IPC-2221): Giữ khoảng cách Creepage/Clearance ≥ 3.0–5.0 mm dưới Opto FOD410 giữa khối kích DC (CN3) và khối AC công suất (Triac, CN1/CN2/CN4).',
            'Đường đồng AC (ACL, ACN, LOAD1, LOAD2) bản rộng ≥ 1.5–2.5 mm và bổ sung Thermal Vias tản nhiệt cho Triac TO-252.'
        ],
        ipcFocus: 'Mạch điều áp AC 220V (60×40mm): cách ly an toàn cao áp AC/DC dưới Opto FOD410 (IPC-2221), đúng footprint 2512/1206/TO-252.'
    },
    {
        id: 6,
        code: '06',
        shortName: 'Đề 06: Tạo xung PWM TL494',
        title: 'Đề 06: Bộ tạo xung PWM dựa trên IC TL494',
        source: 'TL494 PWM Signal Generator Module',
        duration: '150 phút',
        targetWidthMm: 60,
        targetHeightMm: 40,
        minPowerTraceMm: 0.4,
        schematicImg: 'static/images/exams/de_06_schematic.png',
        sizeImg: 'static/images/exams/de_06_size.png',
        refImg: 'static/images/exams/de_06_ref.png',
        footprintSpecs: [
            { part: 'Các điện trở', fp: '1206' },
            { part: 'IC TL494', fp: 'Kiểu dán SOIC14 (hoặc SOIC16)' },
            { part: 'Các tụ điện', fp: '1206' },
            { part: 'CN1, CN2, CN3, CN4', fp: 'Jumper 2.54 mm' },
            { part: 'Biến trở vi chỉnh PR1, PR2', fp: '3296W' },
            { part: 'LED D1', fp: '1206' }
        ],
        expectedParts: ['TL494', 'PR1', 'PR2', '10K', '2M', '4.7K', '100nF', '10uF', '10nF', '1206', '3296'],
        expectedPartLabels: [
            'IC điều chế PWM U1 (TL494 - Kiểu dán SOIC14/SOIC16)',
            'Biến trở vi chỉnh PR1 (10K - PWM) & PR2 (2M - FREQ) (Footprint: 3296W)',
            'Các điện trở R1..R18, Tụ C1 (100nF), C2 (10uF), C4 (10nF), LED D1 (Footprint: SMD 1206)',
            'CN1 (SIP4), CN2 (SIP6), CN3 (SIP3), CN4 (SIP2), J1 (Jumper 2.54mm)'
        ],
        constraints: [
            'Kích thước PCB: 60 mm × 40 mm.',
            'Đặt tên Project Altium là TÊN CỦA SINH VIÊN.',
            'Đúng kiểu chân: Điện trở/Tụ điện/LED (1206), IC TL494 (SOIC14), PR1/PR2 (3296W), CN1..CN4 (Jumper 2.54mm).',
            'Tụ lọc nguồn C1 (100nF), C2 (10uF) đặt sát chân VCC (12) và GND (7) của TL494; tụ tạo dao động C4 (10nF) đặt sát chân CT (5).',
            'Các Jumper CN1, CN2, CN3, CN4 bố trí gọn gàng dọc mép bo, ghi rõ ký hiệu chân (VC, C2, C1, E2, E1, GD...) trên Top Overlay (IPC-A-610).'
        ],
        ipcFocus: 'Mạch PWM TL494 (60×40mm): đúng footprint SMD 1206/SOIC/3296W, tụ C1/C4 đặt sát IC, silkscreen tên chân jumper rõ nét.'
    }
];

const IPC_STANDARDS_REF = [
    {
        code: 'IPC-2221B',
        title: 'Tiêu chuẩn chung về thiết kế PCB (Clearance, Creepage & Quy tắc vật lý)',
        items: [
            'Khoảng cách mép bo (Board Edge Clearance): Linh kiện và đường đồng cách mép bo ≥ 0.5 mm (khuyến nghị 1.0 mm) để tránh mẻ khi cắt mạch.',
            'Khoảng cách an toàn điện áp (Electrical Clearance): Mạch 5V–24V tối thiểu ≥ 0.15 mm (6 mil), khuyến nghị 0.25 mm (10 mil). Mạch AC 220V (Đề 03 Rơle, Đề 05 Triac): khe hở cách ly khối AC và DC tối thiểu ≥ 2.5–4.0 mm.',
            'Góc đi dây (Routing Angle): Đi dây góc 45° hoặc bo tròn (Arc); TUYỆT ĐỐI tránh góc nhọn (< 90°) gây hiệu ứng bẫy axit và hạn chế góc vuông 90°.',
            'Lỗ bắt vít (Mounting Hole): Cách đường mạch tối thiểu 1.0–1.5 mm.'
        ]
    },
    {
        code: 'IPC-2152',
        title: 'Tiêu chuẩn tính độ rộng đường mạch theo dòng điện (Current Carrying Capacity)',
        items: [
            'Với đồng tiêu chuẩn 1 oz (35 µm) và độ tăng nhiệt cho phép ΔT = 10°C (lớp ngoài):',
            '• Dòng tín hiệu < 0.3A (TL494, điều khiển): Độ rộng tối thiểu 0.25 mm (10 mil) — không nhỏ hơn 0.15 mm (6 mil).',
            '• Dòng 1.0A: Độ rộng tối thiểu ~ 0.35–0.50 mm (14–20 mil).',
            '• Dòng 3.0A (Đề 01 LM2596, Đề 04 LM5104): Độ rộng tối thiểu ≥ 1.2–2.0 mm (50–80 mil) hoặc dùng Polygon Pour.',
            '• Dòng công suất cao (Đề 02 Dual MOSFET, Đề 03 Rơle 10A, Đề 05 Triac AC): Độ rộng ≥ 2.5–4.5 mm (hoặc Polygon Pour cả 2 lớp có Via khâu).'
        ]
    },
    {
        code: 'IPC-7351',
        title: 'Tiêu chuẩn Footprint, Courtyard & Bố trí linh kiện (Component Placement)',
        items: [
            'Kiểm tra đúng chuẩn Footprint yêu cầu của đề thi (SMD 0805, SMD 1206, 2512, TO-252, TO263-5, SOP-8, SOIC14, SOT-23, SOT-80, 3296W, Cầu đấu 5.08mm...).',
            'Tụ lọc nguồn / Decoupling Capacitor (100nF, 10µF, tụ Bootstrap) luôn đặt sát chân nguồn IC nhất có thể.',
            'Bố trí linh kiện cùng chiều, giữ Courtyard giữa các linh kiện ≥ 0.25–0.5 mm để thuận tiện lắp ráp và hàn.',
            'Đầu nối (Cầu đấu 5.08mm, Jumper 2.54mm) và Biến trở (3296W) đặt ở mép bo hướng ra ngoài.'
        ]
    },
    {
        code: 'IPC-A-610 & DFM',
        title: 'Tiêu chuẩn lắp ráp điện tử & Khả năng sản xuất (Silkscreen, Solder Mask, Gerber)',
        items: [
            'Lớp Silkscreen (Top Overlay): Không đè lên Pad hàn linh kiện và lỗ khoan; kích thước chữ rõ nét (Height ≥ 0.8–1.0 mm, Width ≥ 0.15 mm).',
            'Thermal Relief: Khi kết nối Pad chân linh kiện vào vùng phủ đồng lớn (Polygon Pour GND/VCC), bật Thermal Relief để dễ hàn.',
            'Bộ file Gerber & NC Drill đầy đủ: Top Copper (.GTL), Bottom Copper (.GBL), Top/Bottom Solder Mask (.GTS/.GBS), Top Silkscreen (.GTO), Board Outline (.GKO/.GM1), NC Drill (.TXT/.DRL).',
            'Lỗ khoan tối thiểu (Min Drill): ≥ 0.3 mm (Via phổ biến 0.3/0.6 mm hoặc 0.4/0.8 mm).'
        ]
    }
];
