// 전역 상태 관리
let globalData = [];
let globalHeaders = [];
let roasChartInstance = null;
let correlationChartInstance = null;
let scatterChartInstance = null;

const DEFAULT_CSV_FILENAME = "[Cohort ROAS Heatmap] Cookie Run_ Kingdom (672507989) _ All_Campaigns - Sheet1.csv";

// 드롭다운 커스텀 매핑 규칙
const EXCLUDED_COLUMNS = ['D7', 'D8', 'D9', 'D10', 'D11', 'D12'];
const CUSTOM_LABELS = {
    'D21': 'D20',
    'D30': 'D27',
    'D45': 'D29',
    'D60': 'D59',
    'D90': 'D89'
};
const ADDED_COLUMNS = ['D119'];

// DOM 요소
const statusBadge = document.getElementById('data-status');
const dDaySelect = document.getElementById('d-day-select');
const targetInput = document.getElementById('target-roas-input');
const outlierToggle = document.getElementById('outlier-toggle');
const analyzeBtn = document.getElementById('analyze-btn');
const chartIndicator = document.getElementById('chart-title-indicator');
const fileInput = document.getElementById('csv-file-input');
const fileDropArea = document.getElementById('file-drop-area');
const dropTextLabel = document.getElementById('drop-text-label');

// 고급 분석 DOM
const currentCorrBadge = document.getElementById('current-correlation-badge');
const diminishingBadge = document.getElementById('diminishing-point-badge');
const summaryBanner = document.getElementById('summary-banner');
const summaryStatusTag = document.getElementById('summary-status-tag');
const summaryText = document.getElementById('summary-text');

// 초기화
document.addEventListener('DOMContentLoaded', () => {
    loadDefaultCsv();
    setupEventListeners();
});

async function loadDefaultCsv() {
    try {
        const response = await fetch(`./${encodeURIComponent(DEFAULT_CSV_FILENAME)}`);
        if (!response.ok) throw new Error('네트워크 응답 에러');
        const csvText = await response.text();
        parseAndInit(csvText, true, "기본 데이터 로드 완료");
    } catch (error) {
        console.warn("로컬 파일 자동 fetch 실패:", error);
        setStatus('warning', '<i class="fa-solid fa-triangle-exclamation"></i> 파일 첨부 필요');
        dropTextLabel.innerHTML = '<i class="fa-solid fa-triangle-exclamation" style="color:#fbbf24"></i> 로컬 파일을 드래그하여 넣어주세요';
    }
}

function parseAndInit(csvText, autoAnalyze = false, successMsg = "파일 파싱 완료") {
    Papa.parse(csvText, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
            if (!results.data || results.data.length === 0) {
                setStatus('warning', '<i class="fa-solid fa-circle-xmark"></i> 파싱 실패 (빈 데이터)');
                return;
            }
            globalData = results.data;
            globalHeaders = results.meta.fields;

            populateDropdown();
            
            if (autoAnalyze) {
                updateChart();
                setStatus('success', `<i class="fa-solid fa-circle-check"></i> ${successMsg}`);
            } else {
                setStatus('success', `<i class="fa-solid fa-circle-check"></i> ${successMsg} (분석 대기중)`);
            }
        },
        error: (err) => {
            setStatus('warning', '<i class="fa-solid fa-circle-xmark"></i> 파싱 에러');
            console.error(err);
        }
    });
}

function setStatus(type, htmlContent) {
    statusBadge.className = `status-badge ${type}`;
    statusBadge.innerHTML = htmlContent;
}

function populateDropdown() {
    dDaySelect.innerHTML = '';
    const dHeaders = globalHeaders.filter(h => /^D\d+$/.test(h));
    
    if (dHeaders.length === 0) {
        globalHeaders.forEach(h => { if (h !== 'Day' && h !== 'Cost (USD)') dHeaders.push(h); });
    }

    const filteredHeaders = dHeaders.filter(h => !EXCLUDED_COLUMNS.includes(h));
    ADDED_COLUMNS.forEach(addCol => { if (!filteredHeaders.includes(addCol)) filteredHeaders.push(addCol); });

    let defaultSelected = filteredHeaders.includes('D1') ? 'D1' : filteredHeaders[0];

    filteredHeaders.forEach(header => {
        const opt = document.createElement('option');
        opt.value = header;
        const displayLabel = CUSTOM_LABELS[header] || header;
        opt.textContent = `${displayLabel} ROAS`;
        if (header === defaultSelected) opt.selected = true;
        dDaySelect.appendChild(opt);
    });

    chartIndicator.textContent = CUSTOM_LABELS[defaultSelected] || defaultSelected;
}

function updateChart() {
    if (globalData.length === 0) return;

    setStatus('warning', '<i class="fa-solid fa-spinner fa-spin"></i> 통계 엔진 분석중...');

    setTimeout(() => {
        const selectedColumn = dDaySelect.value;
        const displayLabel = CUSTOM_LABELS[selectedColumn] || selectedColumn;
        const targetValue = parseFloat(targetInput.value) || 0;
        const applyOptimization = outlierToggle.checked;
        chartIndicator.textContent = displayLabel;

        const validPercents = [];
        globalData.forEach(row => {
            const val = parseFloat(row[selectedColumn]);
            if (!isNaN(val) && val > 0) validPercents.push(val * 100);
        });
        validPercents.sort((a, b) => a - b);

        let threshold = 200; 
        if (validPercents.length > 5) {
            const p90 = validPercents[Math.floor(validPercents.length * 0.9)];
            const baseCeiling = Math.max(p90 * 1.6, targetValue * 1.5, 100);
            threshold = Math.ceil(baseCeiling / 10) * 10;
        }

        const labels = [];
        const costPoints = [];
        const chartPoints = [];
        const targetPoints = [];
        const corrPairs = [];

        globalData.forEach(row => {
            const dayLabel = row['Day'] || 'Unknown';
            labels.push(dayLabel);
            targetPoints.push(targetValue);

            const costVal = parseFloat(row['Cost (USD)']) || 0;
            costPoints.push(costVal);

            const val = parseFloat(row[selectedColumn]);
            if (isNaN(val)) {
                chartPoints.push({ x: dayLabel, y: null, original: null, isOutlier: false });
                return;
            }

            const realPercent = parseFloat((val * 100).toFixed(2));
            let chartY = realPercent;
            let isOutlier = false;

            if (applyOptimization && realPercent > threshold * 1.2) {
                chartY = threshold;
                isOutlier = true;
            }

            chartPoints.push({ x: dayLabel, y: chartY, original: realPercent, isOutlier: isOutlier });

            if (costVal > 0) {
                corrPairs.push({ day: dayLabel, cost: costVal, roas: realPercent });
            }
        });

        renderMainChart(labels, costPoints, chartPoints, targetPoints, displayLabel, threshold);
        
        // 핵심: 목표 방어선 기반 한계 예산 통계 엔진 호출
        updateThresholdDefenseAnalysis(corrPairs, displayLabel, targetValue);
        
        setStatus('success', '<i class="fa-solid fa-circle-check"></i> 분석 및 렌더링 완료');
    }, 50);
}

function renderMainChart(labels, costPoints, chartPoints, targetPoints, columnLabel, ceilingMax) {
    const ctx = document.getElementById('roasChart').getContext('2d');
    if (roasChartInstance) roasChartInstance.destroy();

    const gradientFill = ctx.createLinearGradient(0, 0, 0, 400);
    gradientFill.addColorStop(0, 'rgba(59, 130, 246, 0.25)');
    gradientFill.addColorStop(1, 'rgba(59, 130, 246, 0.0)');

    roasChartInstance = new Chart(ctx, {
        data: {
            labels: labels,
            datasets: [
                {
                    type: 'bar',
                    label: '지출액 (Cost)',
                    data: costPoints,
                    yAxisID: 'y-axis-cost',
                    backgroundColor: 'rgba(148, 163, 184, 0.2)',
                    borderColor: 'rgba(148, 163, 184, 0.5)',
                    borderWidth: 1,
                    borderRadius: 4,
                    order: 2
                },
                {
                    type: 'line',
                    label: `Actual (${columnLabel})`,
                    data: chartPoints,
                    parsing: { xAxisKey: 'x', yAxisKey: 'y' },
                    yAxisID: 'y-axis-roas',
                    borderColor: '#3b82f6',
                    backgroundColor: gradientFill,
                    borderWidth: 3,
                    fill: true,
                    tension: 0.3,
                    pointBackgroundColor: ctx => ctx.raw?.isOutlier ? '#ef4444' : '#3b82f6',
                    pointBorderColor: '#ffffff',
                    pointRadius: ctx => ctx.raw?.isOutlier ? 7 : (chartPoints.length > 50 ? 0 : 4),
                    pointHoverRadius: 8,
                    spanGaps: true,
                    segment: {
                        borderColor: ctx => (ctx.p0.raw?.isOutlier || ctx.p1.raw?.isOutlier) ? 'rgba(239, 68, 68, 0.6)' : '#3b82f6',
                        borderDash: ctx => (ctx.p0.raw?.isOutlier || ctx.p1.raw?.isOutlier) ? [6, 6] : undefined,
                    },
                    order: 1
                },
                {
                    type: 'line',
                    label: '목표 ROAS',
                    data: targetPoints,
                    yAxisID: 'y-axis-roas',
                    borderColor: '#ef4444',
                    borderWidth: 2,
                    borderDash: [6, 4],
                    fill: false,
                    pointRadius: 0,
                    pointHoverRadius: 0,
                    order: 0
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { top: 12 } },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(15, 23, 42, 0.95)',
                    titleFont: { size: 13, weight: 'bold' },
                    bodyFont: { size: 12 },
                    padding: 12,
                    cornerRadius: 8,
                    callbacks: {
                        label: function(context) {
                            const datasetIndex = context.datasetIndex;
                            if (datasetIndex === 0) return `지출액 (Cost): $${(context.parsed.y || 0).toLocaleString()} USD`;
                            if (datasetIndex === 2) return `목표 ROAS: ${context.parsed.y}%`;
                            const pointData = context.raw;
                            if (!pointData || pointData.original === null) return '데이터 없음';
                            if (pointData.isOutlier) {
                                return [`Actual ROAS: ${pointData.original.toLocaleString()}% 🔥`, `(차트 최상단 천장 고정 표시)`];
                            }
                            return `Actual ROAS: ${pointData.original.toLocaleString()}%`;
                        }
                    }
                }
            },
            scales: {
                x: { grid: { color: 'rgba(255, 255, 255, 0.05)', drawBorder: false }, ticks: { color: '#94a3b8', font: { size: 11 }, maxTicksLimit: 15 } },
                'y-axis-cost': {
                    type: 'linear',
                    position: 'left',
                    grid: { color: 'rgba(255, 255, 255, 0.05)', drawBorder: false },
                    ticks: { color: '#94a3b8', font: { size: 11 }, callback: value => '$' + value.toLocaleString() },
                    title: { display: true, text: '스펜딩 금액 (USD)', color: '#cbd5e1', font: { size: 11, weight: 'bold' } },
                    min: 0
                },
                'y-axis-roas': {
                    type: 'linear',
                    position: 'right',
                    grid: { drawOnChartArea: false, drawBorder: false },
                    ticks: { color: '#94a3b8', font: { size: 11 }, callback: value => value + '%' },
                    title: { display: true, text: 'ROAS (%)', color: '#cbd5e1', font: { size: 11, weight: 'bold' } },
                    max: outlierToggle.checked ? ceilingMax : undefined,
                    min: 0
                }
            }
        }
    });
}

/* ================= 고급 심층 통계 분석 코어 (목표 방어선 산출 엔진) ================= */

function calculatePearson(xArr, yArr) {
    const n = xArr.length;
    if (n < 2) return 0;
    const sumX = xArr.reduce((a,b)=>a+b,0);
    const sumY = yArr.reduce((a,b)=>a+b,0);
    const meanX = sumX / n;
    const meanY = sumY / n;
    let num = 0, denX = 0, denY = 0;
    for(let i=0; i<n; i++) {
        const dx = xArr[i] - meanX;
        const dy = yArr[i] - meanY;
        num += dx * dy;
        denX += dx * dx;
        denY += dy * dy;
    }
    if (denX === 0 || denY === 0) return 0;
    return num / Math.sqrt(denX * denY);
}

// 선형 회귀 피팅 (y = ax + b)
function fitLinear(xArr, yArr) {
    const n = xArr.length;
    if (n < 2) return null;
    let sumX=0, sumY=0, sumXY=0, sumX2=0;
    for(let i=0; i<n; i++) {
        sumX += xArr[i];
        sumY += yArr[i];
        sumXY += xArr[i] * yArr[i];
        sumX2 += xArr[i] * xArr[i];
    }
    const den = (n * sumX2 - sumX * sumX);
    if (Math.abs(den) < 1e-9) return null;
    const a = (n * sumXY - sumX * sumY) / den;
    const b = (sumY - a * sumX) / n;
    return { a, b };
}

// 2차 다항 회귀 피팅 (y = ax^2 + bx + c)
function fitQuadratic(xArr, yArr) {
    const n = xArr.length;
    if (n < 3) return null;
    let sX=0, sX2=0, sX3=0, sX4=0, sY=0, sXY=0, sX2Y=0;
    for(let i=0; i<n; i++) {
        const x = xArr[i];
        const y = yArr[i];
        const x2 = x * x;
        sX += x; sX2 += x2; sX3 += x2 * x; sX4 += x2 * x2;
        sY += y; sXY += x * y; sX2Y += x2 * y;
    }
    
    const detA = sX4*(sX2*n - sX*sX) - sX3*(sX3*n - sX2*sX) + sX2*(sX3*sX - sX2*sX2);
    if (Math.abs(detA) < 1e-9) return null;
    
    const detA1 = sX2Y*(sX2*n - sX*sX) - sX3*(sXY*n - sY*sX) + sX2*(sXY*sX - sY*sX2);
    const a = detA1 / detA;
    
    const detA2 = sX4*(sXY*n - sY*sX) - sX2Y*(sX3*n - sX2*sX) + sX2*(sX3*sY - sX2*sXY);
    const b = detA2 / detA;
    
    const detA3 = sX4*(sX2*sY - sX*sXY) - sX3*(sX3*sY - sX2*sXY) + sX2Y*(sX3*sX - sX2*sX2);
    const c = detA3 / detA;
    
    return { a, b, c };
}

// 핵심 로직: 목표 방어선 기반 한계 예산 분석 엔진
function updateThresholdDefenseAnalysis(corrPairs, columnLabel, targetRoas) {
    if (corrPairs.length < 5) return;

    // 1. 데이터 정제 규칙: 전체 데이터에서 ROAS 상위 5%에 해당하는 극단적 노이즈/이상치 완전히 제외
    const sortedByRoas = [...corrPairs].sort((a,b) => a.roas - b.roas);
    const p95Index = Math.floor(sortedByRoas.length * 0.95);
    const p95RoasLimit = sortedByRoas[p95Index].roas;
    
    // 상위 5%를 제외한 95%의 진성 정제 데이터셋 구축
    const filteredPairs = corrPairs.filter(p => p.roas <= p95RoasLimit);
    const fullX = filteredPairs.map(p => p.cost);
    const fullY = filteredPairs.map(p => p.roas);
    const totalR = calculatePearson(fullX, fullY);

    // 2. 롤링 윈도우 상관분석 (최근 30일 시계열)
    const rollingWindow = 30;
    const rollLabels = [];
    const rollData = [];
    const sortedByDay = [...corrPairs].sort((a,b) => a.day.localeCompare(b.day));
    
    for(let i = rollingWindow - 1; i < sortedByDay.length; i++) {
        const windowX = [];
        const windowY = [];
        for(let j = i - rollingWindow + 1; j <= i; j++) {
            // 롤링 윈도우 내에서도 상위 5% 기준을 넘는 점들은 제외하여 트렌드 보호
            if (sortedByDay[j].roas <= p95RoasLimit) {
                windowX.push(sortedByDay[j].cost);
                windowY.push(sortedByDay[j].roas);
            }
        }
        rollLabels.push(sortedByDay[i].day);
        const r = calculatePearson(windowX, windowY);
        rollData.push(isNaN(r) ? 0 : parseFloat(r.toFixed(2)));
    }

    const recentR = rollData.length > 0 ? rollData[rollData.length - 1] : totalR;
    currentCorrBadge.textContent = `r = ${recentR > 0 ? '+' : ''}${recentR.toFixed(2)}`;
    currentCorrBadge.style.borderColor = recentR < -0.3 ? '#ef4444' : (recentR > 0.3 ? '#10b981' : '#cbd5e1');
    currentCorrBadge.style.color = recentR < -0.3 ? '#f87171' : (recentR > 0.3 ? '#34d399' : '#f8fafc');

    renderCorrelationChart(rollLabels, rollData);

    // 3. 추세선 피팅 및 교차점(Threshold Budget) 산출
    const minCost = Math.min(...fullX);
    const maxCost = Math.max(...fullX);
    let thresholdBudget = null;
    const curvePoints = [];

    // 2차 다항 피팅 시도
    const quad = fitQuadratic(fullX, fullY);
    
    if (quad && quad.a !== 0) {
        // 산점도 렌더링용 추세선 좌표 도출
        const step = (maxCost - minCost) / 50;
        for(let x = minCost; x <= maxCost; x += step) {
            curvePoints.push({ x: x, y: quad.a*x*x + quad.b*x + quad.c });
        }
        
        // 교차점 근의 공식: a*x^2 + b*x + (c - targetRoas) = 0
        const A = quad.a;
        const B = quad.b;
        const C = quad.c - targetRoas;
        const D = B*B - 4*A*C;
        
        if (D >= 0) {
            const root1 = (-B - Math.sqrt(D)) / (2*A);
            const root2 = (-B + Math.sqrt(D)) / (2*A);
            
            // 두 근 중 감소 추세(미분계수 2ax+b < 0) 구간에 위치하며, 양의 실수인 합리적 예산 지점 선택
            const candidates = [root1, root2].filter(r => r > 0 && (2*A*r + B) < 0);
            if (candidates.length > 0) {
                // 데이터 범위와 가까운 합리적 교차 근 채택
                thresholdBudget = Math.round(Math.min(...candidates));
            } else {
                // 감소 구간 근이 없다면 단순히 양수 근 중 최솟값 채택
                const posRoots = [root1, root2].filter(r => r > 0);
                if (posRoots.length > 0) thresholdBudget = Math.round(Math.min(...posRoots));
            }
        }
    }

    // 2차 피팅으로 교차점이 도출되지 않거나 선형에 가까울 경우, 단순 선형 회귀(y = ax + b) 폴백 적용
    if (thresholdBudget === null) {
        const lin = fitLinear(fullX, fullY);
        if (lin && lin.a !== 0) {
            // 선형 차트 좌표 렌더링
            curvePoints.length = 0;
            curvePoints.push({ x: minCost, y: lin.a*minCost + lin.b });
            curvePoints.push({ x: maxCost, y: lin.a*maxCost + lin.b });
            
            // 교차점 산출: x = (target - b) / a
            const crossX = (targetRoas - lin.b) / lin.a;
            if (crossX > 0) thresholdBudget = Math.round(crossX);
        }
    }

    // 산점도 렌더링 데이터 적재
    const scatterPoints = filteredPairs.map(p => ({ x: p.cost, y: p.roas }));
    
    renderThresholdScatterChart(scatterPoints, curvePoints, thresholdBudget, targetRoas, columnLabel);

    // 4. 전략 자문 보고 메시지 로직 연산
    const recent30Pairs = sortedByDay.slice(-30);
    const currentAvgCost = Math.round(recent30Pairs.reduce((sum, p) => sum + p.cost, 0) / recent30Pairs.length);

    updateDefenseConsultantBanner(currentAvgCost, thresholdBudget, targetRoas, columnLabel);
}

function renderCorrelationChart(labels, data) {
    const ctx = document.getElementById('correlationChart').getContext('2d');
    if (correlationChartInstance) correlationChartInstance.destroy();

    correlationChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: '30일 롤링 상관계수 (r)',
                data: data,
                borderColor: '#a855f7',
                backgroundColor: 'rgba(168, 85, 247, 0.1)',
                borderWidth: 2.5,
                fill: true,
                tension: 0.3,
                pointRadius: 0,
                pointHoverRadius: 5,
                segment: {
                    borderColor: ctx => ctx.p1.parsed.y < 0 ? '#ef4444' : '#a855f7'
                }
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(15, 23, 42, 0.95)',
                    callbacks: { label: context => `피어슨 상관계수: ${context.parsed.y.toFixed(2)}` }
                }
            },
            scales: {
                x: { grid: { display: false }, ticks: { color: '#94a3b8', font: { size: 10 }, maxTicksLimit: 10 } },
                y: {
                    grid: { color: 'rgba(255,255,255,0.05)' },
                    ticks: { color: '#94a3b8', font: { size: 10 } },
                    min: -1, max: 1,
                    title: { display: true, text: 'Pearson r (-1 ~ 1)', color: '#cbd5e1', font: { size: 10 } }
                }
            }
        }
    });
}

// 개편된 목표 방어선 산점도 렌더링기
function renderThresholdScatterChart(scatterData, curveData, thresholdBudget, targetRoas, columnLabel) {
    const ctx = document.getElementById('scatterChart').getContext('2d');
    if (scatterChartInstance) scatterChartInstance.destroy();

    diminishingBadge.innerHTML = thresholdBudget 
        ? `<span style="font-size:0.85rem; font-weight:normal; color:#cbd5e1">목표 방어 한계 예산 =</span> $${thresholdBudget.toLocaleString()}` 
        : `<span style="font-size:0.85rem; font-weight:normal; color:#cbd5e1">목표 방어 한계 예산 =</span> 교차점 없음`;
    diminishingBadge.style.borderColor = thresholdBudget ? '#3b82f6' : '#cbd5e1';
    diminishingBadge.style.color = thresholdBudget ? '#60a5fa' : '#f8fafc';

    const minX = Math.min(...scatterData.map(p => p.x), 0);
    const maxX = Math.max(...scatterData.map(p => p.x)) * 1.05;
    const maxY = Math.max(...scatterData.map(p => p.y), targetRoas) * 1.1;

    // 교차점 수직선 및 목표선 수평선 병렬 적재
    const auxDatasets = [];
    
    // 목표 ROAS 수평선 (빨간 점선)
    auxDatasets.push({
        type: 'line',
        label: '목표 방어선 (Target ROAS)',
        data: [{ x: minX, y: targetRoas }, { x: maxX, y: targetRoas }],
        borderColor: '#ef4444',
        borderWidth: 2,
        borderDash: [6, 4],
        fill: false,
        pointRadius: 0,
        pointHoverRadius: 0
    });

    // 한계 예산 수직선 (파란색 강조선)
    if (thresholdBudget !== null) {
        auxDatasets.push({
            type: 'line',
            label: '스케일업 한계점 (Threshold Budget)',
            data: [{ x: thresholdBudget, y: 0 }, { x: thresholdBudget, y: maxY }],
            borderColor: '#3b82f6',
            borderWidth: 2.5,
            borderDash: [4, 4],
            fill: false,
            pointRadius: 0,
            pointHoverRadius: 0
        });
    }

    scatterChartInstance = new Chart(ctx, {
        data: {
            datasets: [
                {
                    type: 'scatter',
                    label: `정제 분포 (상위 5% 제외)`,
                    data: scatterData,
                    backgroundColor: 'rgba(236, 72, 153, 0.6)',
                    borderColor: '#ec4899',
                    pointRadius: 5,
                    pointHoverRadius: 7,
                    order: 3
                },
                {
                    type: 'line',
                    label: '효율 감소 추세선',
                    data: curveData,
                    borderColor: '#a855f7',
                    borderWidth: 2.5,
                    fill: false,
                    pointRadius: 0,
                    pointHoverRadius: 0,
                    tension: 0.4,
                    order: 2
                },
                ...auxDatasets
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(15, 23, 42, 0.95)',
                    callbacks: {
                        label: function(context) {
                            const dsLabel = context.dataset.label || '';
                            if (dsLabel.includes('목표 방어선')) return `목표 ROAS: ${targetRoas}%`;
                            if (dsLabel.includes('스케일업 한계점')) return `한계 예산 (Threshold Budget): $${thresholdBudget.toLocaleString()} USD`;
                            if (dsLabel.includes('추세선')) return `추세 추정 ROAS: ${context.parsed.y.toFixed(2)}%`;
                            return `Cost: $${context.parsed.x.toLocaleString()} / ROAS: ${context.parsed.y}%`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    type: 'linear',
                    position: 'bottom',
                    grid: { color: 'rgba(255,255,255,0.05)' },
                    ticks: { color: '#94a3b8', font: { size: 10 }, callback: val => '$' + val.toLocaleString() },
                    title: { display: true, text: '스펜딩 금액 (Cost)', color: '#cbd5e1', font: { size: 10 } }
                },
                y: {
                    grid: { color: 'rgba(255,255,255,0.05)' },
                    ticks: { color: '#94a3b8', font: { size: 10 }, callback: val => val + '%' },
                    title: { display: true, text: `ROAS (%)`, color: '#cbd5e1', font: { size: 10 } },
                    min: 0
                }
            }
        }
    });
}

// 개편된 전략 자문 보고 메시지 렌더링기 (목표 방어선 규칙 100% 반영)
function updateDefenseConsultantBanner(currentAvgCost, thresholdBudget, targetRoas, columnLabel) {
    summaryBanner.className = 'glass-card summary-banner';
    
    let statusClass = '';
    let statusTagText = '';
    let mainDescription = '';
    let top1Action = '';

    if (thresholdBudget === null) {
        // 교차점이 산출되지 않는 특수 국면 (예산과 성과가 완벽히 정비례하거나 추세선이 목표선 위에 붕 떠 있을 때)
        statusClass = 'success';
        statusTagText = '[무제한 확장] 완벽 방어 국면';
        mainDescription = `현재 도출된 효율 감소 추세선 전체가 설정하신 목표 ROAS(<strong>${targetRoas}%</strong>)를 월등히 상회하며 교차점이 발생하지 않는 환상적인 고효율 국면입니다. 예산 확장에 따른 성과 저하(체감) 속도보다 베이스라인 전환율이 압도적으로 높으므로, 예산 상한에 구애받지 않고 전면적인 볼륨 확장을 추진하실 수 있습니다.`;
        top1Action = '소재 피로도 모니터링을 병행하며 일일 스펜딩 상한선을 단계적으로 무제한 확장';
    } else if (currentAvgCost < thresholdBudget) {
        // 규칙 4-A: 현재 평균 예산 < 한계 예산
        statusClass = 'success';
        statusTagText = '[안전 스케일업] 목표 방어 국면';
        const headroom = thresholdBudget - currentAvgCost;
        
        mainDescription = `최근 30일간 집행된 일일 평균 예산(<strong>$${currentAvgCost.toLocaleString()} USD</strong>)은 데이터 전체의 흐름을 반영한 추세선이 목표 ROAS(<strong>${targetRoas}%</strong>)와 교차하는 스케일업 한계점(<strong>$${thresholdBudget.toLocaleString()} USD</strong>) 아래에 안전하게 안착되어 있습니다. 목표 ROAS를 완벽하게 방어하며 추가로 증액 가능한 예산 여력(Headroom)은 정확히 <strong>$${headroom.toLocaleString()} USD</strong>입니다. 특정일의 노이즈에 휘둘리지 않는 견고한 성장 자산이 확보되어 있으므로, 여력 범위 내에서 적극적인 스케일업을 권장합니다.`;
        
        top1Action = `목표 방어선($${thresholdBudget.toLocaleString()} USD) 도달 전까지 일일 예산을 증액하여 전체 매출 볼륨 극대화`;
    } else {
        // 규칙 4-B: 현재 평균 예산 >= 한계 예산
        statusClass = 'danger';
        statusTagText = '[효율 개선 시급] 목표선 이탈 위험 국면';
        
        mainDescription = `최근 30일간 집행된 일일 평균 예산(<strong>$${currentAvgCost.toLocaleString()} USD</strong>)이 산출된 스케일업 한계점(<strong>$${thresholdBudget.toLocaleString()} USD</strong>)을 초과하여 집행되고 있습니다. 현재의 예산 규모는 마케팅 체감 곡선상 설정하신 목표 ROAS(<strong>${targetRoas}%</strong>) 달성을 직접적으로 위협하는 비효율 구간에 해당합니다. 예산 증액을 즉시 멈추고, <strong>'소재 다각화'</strong> 및 <strong>'타겟팅 정교화'</strong>를 통해 회귀 추세선 자체를 상향 조정하는 최적화 작업이 최우선 과제입니다.`;
        
        top1Action = '예산 증액 보류 및 크리에이티브 교체/오디언스 필터링을 통한 베이스라인 회수율 개선';
    }

    summaryBanner.classList.add(statusClass);
    summaryStatusTag.textContent = statusTagText;
    
    summaryText.innerHTML = `
        <div class="consultant-report">
            <p class="report-desc">${mainDescription}</p>
            <div class="action-box">
                <span class="action-label"><i class="fa-solid fa-lightbulb"></i> 전략 자문 Top 1 핵심 전략</span>
                <p class="action-desc">${top1Action}</p>
            </div>
        </div>
    `;
}

function setupEventListeners() {
    analyzeBtn.addEventListener('click', updateChart);

    const onConfigChange = (typeLabel) => {
        const display = CUSTOM_LABELS[dDaySelect.value] || dDaySelect.value;
        chartIndicator.textContent = display;
        setStatus('warning', `<i class="fa-solid fa-circle-exclamation"></i> ${typeLabel} 변경됨 (분석 실행 버튼을 눌러주세요)`);
    };

    dDaySelect.addEventListener('change', () => onConfigChange('분석 지표'));
    targetInput.addEventListener('input', () => onConfigChange('목표 ROAS'));
    outlierToggle.addEventListener('change', () => onConfigChange('차트 옵션'));

    fileDropArea.addEventListener('dragover', e => { e.preventDefault(); fileDropArea.classList.add('dragover'); });
    fileDropArea.addEventListener('dragleave', () => fileDropArea.classList.remove('dragover'));
    fileDropArea.addEventListener('drop', e => {
        e.preventDefault(); fileDropArea.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) handleFile(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', e => { if (e.target.files.length > 0) handleFile(e.target.files[0]); });
}

function handleFile(file) {
    if (!file.name.endsWith('.csv')) {
        setStatus('warning', '<i class="fa-solid fa-triangle-exclamation"></i> CSV 파일만 첨부 가능');
        return;
    }
    dropTextLabel.innerHTML = `<i class="fa-solid fa-file-csv" style="color:#34d399"></i> ${file.name}`;
    const reader = new FileReader();
    reader.onload = e => parseAndInit(e.target.result, false, "첨부 파일 로드 완료");
    reader.onerror = () => setStatus('warning', '<i class="fa-solid fa-circle-xmark"></i> 파일 읽기 실패');
    reader.readAsText(file);
}
