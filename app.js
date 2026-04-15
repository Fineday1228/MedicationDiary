/* ============================================
   복약일지 자동 생성기 - Application Logic
   ============================================ */

// ─── Configuration ───
const CONFIG = {
  DATA_API_KEY: 'c08a7950aa77526c55d6b3aa24774afd5955ec835c03e5a55c69ae0f96b64b22',
  GEMINI_MODEL: 'gemini-2.5-flash',
  API_ENDPOINTS: {
    // 낱알식별 정보 (모양, 색상, 이미지)
    DRUG_IDENTIFY: 'https://apis.data.go.kr/1471000/MdcinGrnIdntfcInfoService03/getMdcinGrnIdntfcInfoList03',
    // e약은요 (효능, 주의사항)
    DRUG_EASY_INFO: 'https://apis.data.go.kr/1471000/DrbEasyDrugInfoService/getDrbEasyDrugList',
    // 허가정보 (폴백: 주성분, 약효분류 등)
    DRUG_PERMIT: 'https://apis.data.go.kr/1471000/DrugPrdtPrmsnInfoService07/getDrugPrdtPrmsnInq07',
  },
  MAX_FILE_SIZE: 10 * 1024 * 1024, // 10MB
};

// ─── State ───
const state = {
  geminiApiKey: '',
  uploadedFiles: [],
  patientInfo: {
    name: '',
    ltcNumber: '',
    prescriptionDate: '',
    hospitalName: '',
  },
  drugs: [],
};

// ─── DOM Elements ───
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

const dom = {
  geminiKeyInput: $('#gemini-api-key'),
  geminiKeyStatus: $('#gemini-key-status'),
  uploadZone: $('#upload-zone'),
  fileInput: $('#file-input'),
  imagePreview: $('#image-preview'),
  btnAnalyze: $('#btn-analyze'),
  btnTestData: $('#btn-test-data'),
  sectionProgress: $('#section-progress'),
  stepOcr: $('#step-ocr'),
  stepSearch: $('#step-search'),
  stepComplete: $('#step-complete'),
  resultsSection: $('#results-section'),
  patientName: $('#patient-name'),
  patientLtcNumber: $('#patient-ltc-number'),
  prescriptionDate: $('#prescription-date'),
  hospitalName: $('#hospital-name'),
  drugList: $('#drug-list'),
  drugEmptyState: $('#drug-empty-state'),
  btnAddDrug: $('#btn-add-drug'),
  btnDownload: $('#btn-download'),
  toastContainer: $('#toast-container'),
  geminiModelSelect: $('#gemini-model-select'),
  modelHint: $('#model-hint'),
  btnApiGuide: $('#btn-api-guide'),
  apiGuide: $('#api-guide'),
};

// ─── Initialization ───
function init() {
  loadSettings();
  setupEventListeners();
}

function loadSettings() {
  // Load API Key
  const savedKey = localStorage.getItem('gemini_api_key');
  if (savedKey) {
    dom.geminiKeyInput.value = savedKey;
    state.geminiApiKey = savedKey;
    updateKeyStatus(true);
  }

  // Load Model setting
  const savedModel = localStorage.getItem('gemini_model');
  if (savedModel) {
    CONFIG.GEMINI_MODEL = savedModel;
    if (dom.geminiModelSelect) {
      dom.geminiModelSelect.value = savedModel;
      updateModelHint(savedModel);
    }
  }
}

function setupEventListeners() {
  // API Key input
  dom.geminiKeyInput.addEventListener('input', handleApiKeyInput);

  // Upload zone
  dom.uploadZone.addEventListener('click', () => dom.fileInput.click());
  dom.uploadZone.addEventListener('dragover', handleDragOver);
  dom.uploadZone.addEventListener('dragleave', handleDragLeave);
  dom.uploadZone.addEventListener('drop', handleDrop);
  dom.fileInput.addEventListener('change', handleFileSelect);

  // Analyze button
  dom.btnAnalyze.addEventListener('click', startAnalysis);

  // Test data button
  if (dom.btnTestData) {
    dom.btnTestData.addEventListener('click', loadTestData);
  }

  // Add drug button
  dom.btnAddDrug.addEventListener('click', () => addDrugCard());

  // Download button
  dom.btnDownload.addEventListener('click', downloadExcel);

  // Model Selection
  if (dom.geminiModelSelect) {
    dom.geminiModelSelect.addEventListener('change', (e) => {
      const selectedModel = e.target.value;
      CONFIG.GEMINI_MODEL = selectedModel;
      localStorage.setItem('gemini_model', selectedModel);
      updateModelHint(selectedModel);
    });
  }

  // API Guide Toggle
  if (dom.btnApiGuide) {
    dom.btnApiGuide.addEventListener('click', () => {
      const isVisible = dom.apiGuide.style.display !== 'none';
      dom.apiGuide.style.display = isVisible ? 'none' : 'block';
    });
  }
}

// ─── API Key Management ───
function handleApiKeyInput(e) {
  const key = e.target.value.trim();
  state.geminiApiKey = key;

  if (key.length > 10) {
    localStorage.setItem('gemini_api_key', key);
    updateKeyStatus(true);
  } else {
    updateKeyStatus(false);
  }

  updateAnalyzeButton();
}

function updateKeyStatus(active) {
  const dot = dom.geminiKeyStatus.querySelector('.api-key-status__dot');
  const text = dom.geminiKeyStatus.querySelector('.api-key-status__text');

  dot.className = `api-key-status__dot api-key-status__dot--${active ? 'active' : 'inactive'}`;
  text.textContent = active ? 'API 키가 저장되었습니다' : 'API 키를 입력해주세요';
}

function updateModelHint(modelId) {
  if (!dom.modelHint) return;
  const hintText = Array.from(dom.geminiModelSelect.options)
    .find(opt => opt.value === modelId)?.text.split('—')[1] || '선택됨';
  dom.modelHint.innerHTML = `현재 선택: <strong>${modelId}</strong> — ${hintText}`;
}

// ─── File Upload ───
function handleDragOver(e) {
  e.preventDefault();
  dom.uploadZone.classList.add('upload-zone--dragover');
}

function handleDragLeave(e) {
  e.preventDefault();
  dom.uploadZone.classList.remove('upload-zone--dragover');
}

function handleDrop(e) {
  e.preventDefault();
  dom.uploadZone.classList.remove('upload-zone--dragover');
  const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
  addFiles(files);
}

function handleFileSelect(e) {
  const files = Array.from(e.target.files);
  addFiles(files);
  e.target.value = '';
}

function addFiles(files) {
  for (const file of files) {
    if (file.size > CONFIG.MAX_FILE_SIZE) {
      showToast(`${file.name}: 파일 크기가 10MB를 초과합니다`, 'error');
      continue;
    }
    if (!file.type.startsWith('image/')) {
      showToast(`${file.name}: 이미지 파일만 업로드 가능합니다`, 'error');
      continue;
    }
    state.uploadedFiles.push(file);
  }
  renderImagePreviews();
  updateAnalyzeButton();
}

function removeFile(index) {
  state.uploadedFiles.splice(index, 1);
  renderImagePreviews();
  updateAnalyzeButton();
}

function renderImagePreviews() {
  dom.imagePreview.innerHTML = '';
  state.uploadedFiles.forEach((file, idx) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const item = document.createElement('div');
      item.className = 'image-preview__item';
      item.innerHTML = `
        <img src="${e.target.result}" class="image-preview__img" alt="${file.name}">
        <button class="image-preview__remove" data-index="${idx}" title="삭제">✕</button>
      `;
      item.querySelector('.image-preview__remove').addEventListener('click', (ev) => {
        ev.stopPropagation();
        removeFile(idx);
      });
      dom.imagePreview.appendChild(item);
    };
    reader.readAsDataURL(file);
  });
}

function updateAnalyzeButton() {
  dom.btnAnalyze.disabled = !(state.geminiApiKey.length > 10 && state.uploadedFiles.length > 0);
}

// ─── File to Base64 ───
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ─── Main Analysis Flow ───
async function startAnalysis() {
  if (!state.geminiApiKey || state.uploadedFiles.length === 0) return;

  // Show progress section
  dom.sectionProgress.style.display = '';
  dom.resultsSection.classList.remove('results-section--visible');
  dom.btnAnalyze.disabled = true;
  dom.btnAnalyze.innerHTML = '<span class="spinner"></span> 분석 중...';

  try {
    // Step 1: OCR
    setStepStatus('ocr', 'active');
    const ocrResult = await performOCR();
    setStepStatus('ocr', 'done');

    // Populate patient info
    populatePatientInfo(ocrResult);

    // Step 2 & 3: Process and Lookup Drug Info
    setStepStatus('search', 'active');
    await processData(ocrResult);
    setStepStatus('search', 'done');
    setStepStatus('complete', 'done');
    showToast('✅ 분석이 완료되었습니다! 결과를 확인하고 편집해주세요.', 'success');

  } catch (error) {
    console.error('Analysis error:', error);
    showToast(`❌ 오류 발생: ${error.message}`, 'error');

    // Mark current active step as error
    ['ocr', 'search', 'complete'].forEach(step => {
      const el = $(`#step-${step}`);
      if (el && el.classList.contains('progress-step--active')) {
        setStepStatus(step, 'error');
      }
    });
  } finally {
    dom.btnAnalyze.disabled = false;
    dom.btnAnalyze.innerHTML = '🔍 이미지로 분석 시작';
  }
}

// ─── Test Data Loading ───
async function loadTestData() {
  if (!state.geminiApiKey) {
    showToast('이 기능을 사용하더라도 UI 진행을 위해 임의의 API 키(예: "test_key123456")를 입력란에 넣어주세요.', 'warning');
    dom.geminiKeyInput.focus();
    return;
  }

  // Show progress section
  dom.sectionProgress.style.display = 'block';
  
  // Skip OCR visually
  setStepStatus('ocr', 'done');
  dom.stepOcr.querySelector('.progress-step__sublabel').textContent = 'API 에러 우회를 위해 가상 데이터로 진행합니다';
  
  const mockData = {
    "수급자명": "테스터(가상)",
    "장기요양번호": "L123456789",
    "등급": "3등급",
    "조제일자": new Date().toISOString().slice(0, 10),
    "처방의료기관": "희망의원",
    "ocr_confidence": "high",
    "ocr_notes": "",
    "약품목록": [
      { "약품명": "타이레놀정", "용량": "500mg", "1회투여량": "1정", "1일투여횟수": "3회", "총투여일수": "30일" },
      { "약품명": "레니신정", "용량": "0.1mg", "1회투여량": "1정", "1일투여횟수": "1회", "총투여일수": "30일" },
      { "약품명": "아모잘탄플러스정", "용량": "5/100mg", "1회투여량": "1정", "1일투여횟수": "1회", "총투여일수": "30일" }
    ]
  };

  try {
    setStepStatus('search', 'active');
    await processData(mockData);
    setStepStatus('search', 'done');
    setStepStatus('complete', 'done');
    showToast('테스트 데이터 생성이 완료되었습니다. 다운로드를 테스트해보세요.', 'success');
  } catch (error) {
    console.error(error);
    setStepStatus('search', 'error');
    showToast('약품 검색 중 오류가 발생했습니다.', 'error');
  }
}

// ─── Centralized Data Processing ───
async function processData(data) {
  // 1. Populate patient info
  populatePatientInfo(data);

  // OCR 신뢰도·노트 로그
  if (data.ocr_confidence) {
    const confidenceLabel = { high: '높음 ✅', medium: '보통 ⚠️', low: '낮음 ❌' }[data.ocr_confidence] || data.ocr_confidence;
    console.info(`[OCR] 인식 신뢰도: ${confidenceLabel}`);
    if (data.ocr_notes) console.info(`[OCR] 특이사항: ${data.ocr_notes}`);
    if (data.ocr_confidence === 'low') {
      showToast(`⚠️ OCR 신뢰도가 낮습니다. 결과를 직접 확인해주세요.\n${data.ocr_notes || ''}`, 'warning');
    }
  }

  // 2. Prepare state
  const drugNames = data.약품목록 || [];
  state.drugs = [];

  // 3. UI setup
  dom.resultsSection.classList.add('results-section--visible');
  dom.drugEmptyState.style.display = 'none';
  dom.drugList.innerHTML = ''; // Clear existing cards

  // 4. Sequence drug lookup
  for (let i = 0; i < drugNames.length; i++) {
    const drugItem = drugNames[i];
    const drugName = drugItem.약품명 || drugItem;
    const drugDosage = drugItem.용량 || '';

    if (dom.stepSearch) {
      dom.stepSearch.querySelector('.progress-step__sublabel').textContent =
        `약품 조회 중 (${i + 1}/${drugNames.length}): ${drugName}`;
    }

    const drugInfo = await lookupDrugInfo(drugName);
    drugInfo.dosage = drugDosage;
    // 새 OCR 필드 보존
    drugInfo.perDose    = drugItem['1회투여량'] || '';
    drugInfo.dailyFreq  = drugItem['1일투여횟수'] || '';
    drugInfo.totalDays  = drugItem['총투여일수'] || '';
    state.drugs.push(drugInfo);
    renderDrugCard(drugInfo, i);
  }
}

// ─── OCR via Gemini Vision API ───
async function performOCR() {
  const images = [];
  for (const file of state.uploadedFiles) {
    const base64 = await fileToBase64(file);
    images.push({
      inlineData: {
        mimeType: file.type,
        data: base64,
      },
    });
  }

  const prompt = `당신은 대한민국 의료 문서 분석에 특화된 최고 수준의 OCR·정보추출 전문가입니다.
주어진 이미지(처방전, 약봉투, 조제내역서, 의약품 영수증 등)를 pixel 수준까지 꼼꼼히 분석하여 아래 JSON을 정확히 채우세요.

━━━ 출력 형식 (JSON만, 설명 없음) ━━━
{
  "수급자명": "",
  "장기요양번호": "",
  "등급": "",
  "조제일자": "",
  "처방의료기관": "",
  "약품목록": [
    { "약품명": "", "용량": "", "1회투여량": "", "1일투여횟수": "", "총투여일수": "" }
  ],
  "ocr_confidence": "",
  "ocr_notes": ""
}

━━━ 필드별 추출 규칙 ━━━

[수급자명]
- 환자/수급자/성명 옆 한글 이름
- 주민번호, 생년월일, 성별 코드는 포함 금지

[장기요양번호]
- "장기요양인정번호", "요양번호", "인정번호" 레이블 옆 값
- 없으면 빈 문자열

[등급]
- "장기요양등급", "인정등급" 레이블 옆 값 (예: "3등급", "2등급")
- 없으면 빈 문자열

[조제일자]
- "조제일", "처방일", "발행일", "조제연월일" 레이블 옆 날짜
- 반드시 YYYY-MM-DD 형식으로 변환 (예: 2025.03.15 → 2025-03-15)
- 연도가 두 자리면 2000년대로 해석

[처방의료기관]
- 처방전 상단 의료기관명, 또는 "처방의료기관" 레이블 옆 값
- 약국명이 아닌 병원/의원명을 추출

[약품목록] — 가장 중요한 필드
각 약품마다:
  약품명: 한국 의약품 공식 제품명만. 아래 규칙 엄수:
    · 용량/함량(숫자+단위) 제거: "타이레놀정500mg" → "타이레놀정"
    · 복합제 슬래시 용량 제거: "아모잘탄플러스정5/100mg" → "아모잘탄플러스정"
    · 소수점 용량 제거: "레니신정0.1mg" → "레니신정"
    · "정", "캡슐", "시럽", "산", "액", "과립", "연질캡슐", "필름코팅정" 등 제형명은 약품명에 포함
    · 제조사명, 코드번호, 보험코드(6자리 숫자 등)는 제외
    · 이미지에서 인식된 그대로의 맞춤법 사용 (임의 수정 금지)
  용량: mg/ml/mcg/g/IU 등 단위 포함 전체 함량 문자열 (예: "500mg", "0.1mg", "5/100mg")
  1회투여량: "1회" 또는 "1회량" 열의 값 (예: "1정", "0.5정", "2캡슐"). 없으면 ""
  1일투여횟수: "1일" 또는 "하루" 투여 횟수 (예: "3회", "2회"). 없으면 ""
  총투여일수: "총투여일수", "투여일수" 열 값 (예: "30일", "14일"). 없으면 ""

  추출 우선순위:
    1순위: 조제내역서/약봉투의 약품 테이블 행
    2순위: 처방전 "처방의약품" 섹션
    3순위: 약국 영수증의 품목 행
  비타민·영양제·외용제도 모두 포함. 누락 금지.

[ocr_confidence]
- "high" / "medium" / "low" 중 하나
- 이미지 화질, 기울어짐, 글자 겹침 등을 종합 평가

[ocr_notes]
- 인식 불확실 항목, 글자가 잘린 부분, 특이사항을 간단히 기술
- 없으면 ""

━━━ 공통 주의사항 ━━━
- 이미지가 여러 장이면 모든 장의 약품을 통합하되 중복 제거
- 흐릿하거나 기울어진 텍스트도 맥락으로 유추하여 최선의 값 기입
- 확인 불가한 필드는 빈 문자열("") — 절대 임의 값 생성 금지
- JSON 외 다른 텍스트 출력 절대 금지`;

  const requestBody = {
    contents: [{
      parts: [
        { text: prompt },
        ...images,
      ],
    }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 4096,
      responseMimeType: 'application/json',
    },
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.GEMINI_MODEL}:generateContent?key=${state.geminiApiKey}`;

  let response;
  let retries = 3;
  let delay = 2000;

  for (let i = 0; i < retries; i++) {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    if (response.ok) break;

    const isRateLimitOrOverload = response.status === 429 || response.status === 503;
    if (isRateLimitOrOverload && i < retries - 1) {
      console.warn(`Gemini API 오류 (${response.status}). ${delay}ms 후 자동 재시도... (${i + 1}/${retries-1})`);
      dom.stepOcr.querySelector('.progress-step__sublabel').textContent = `서버 트래픽 과부하 (${response.status}). 자동 재시도 중... (${i + 1}/${retries-1})`;
      await new Promise(resolve => setTimeout(resolve, delay));
      delay *= 1.5; // Backoff
    } else {
      const errData = await response.json().catch(() => ({}));
      throw new Error(`Gemini API 오류 (${response.status}): ${errData.error?.message || '알 수 없는 오류'}`);
    }
  }

  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

  try {
    return JSON.parse(text);
  } catch {
    // Try to extract JSON from markdown code block
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[1].trim());
    }
    throw new Error('OCR 결과를 파싱할 수 없습니다. 이미지를 다시 확인해주세요.');
  }
}

// ─── Populate Patient Info ───
function populatePatientInfo(ocrResult) {
  const ltcStr = [ocrResult.장기요양번호, ocrResult.등급].filter(Boolean).join(' / ');

  dom.patientName.value = ocrResult.수급자명 || '';
  dom.patientLtcNumber.value = ltcStr;
  dom.prescriptionDate.value = ocrResult.조제일자 || '';
  dom.hospitalName.value = ocrResult.처방의료기관 || '';

  state.patientInfo = {
    name: ocrResult.수급자명 || '',
    ltcNumber: ltcStr,
    prescriptionDate: ocrResult.조제일자 || '',
    hospitalName: ocrResult.처방의료기관 || '',
  };
}

// ─── Public Data API: Drug Info Lookup ───
async function lookupDrugInfo(drugName) {
  const result = {
    name: drugName,
    shape: '',
    color: '',
    imageUrl: '',
    className: '',
    efficacy: '',
    usage: '',
    warning: '',
    caution: '',
    interaction: '',
    sideEffect: '',
    storage: '',
    identifyFound: false,
    easyInfoFound: false,
    permitFound: false,
  };

  // Parallel API calls (all 3 APIs)
  const [identifyResult, easyInfoResult, permitResult] = await Promise.allSettled([
    fetchDrugIdentifyInfo(drugName),
    fetchDrugEasyInfo(drugName),
    fetchDrugPermitInfo(drugName),
  ]);

  // Process 낱알식별 정보
  if (identifyResult.status === 'fulfilled' && identifyResult.value) {
    const item = identifyResult.value;
    result.shape = formatShape(item);
    result.color = item.COLOR_CLASS1 || '';
    result.imageUrl = item.ITEM_IMAGE || '';
    result.className = item.CLASS_NAME || '';
    result.name = item.ITEM_NAME || drugName;
    result.identifyFound = true;
  }

  // Process e약은요 정보
  if (easyInfoResult.status === 'fulfilled' && easyInfoResult.value) {
    const item = easyInfoResult.value;
    result.efficacy = cleanHtml(item.efcyQesitm || '');
    result.usage = cleanHtml(item.useMethodQesitm || '');
    result.warning = cleanHtml(item.atpnWarnQesitm || '');
    result.caution = cleanHtml(item.atpnQesitm || '');
    result.interaction = cleanHtml(item.intrcQesitm || '');
    result.sideEffect = cleanHtml(item.seQesitm || '');
    result.storage = cleanHtml(item.depositMethodQesitm || '');
    if (!result.name || result.name === drugName) {
      result.name = item.itemName || drugName;
    }
    result.easyInfoFound = true;
  }

  // Process 허가정보 (e약은요에 없는 전문의약품 등의 폴백)
  if (permitResult.status === 'fulfilled' && permitResult.value) {
    const item = permitResult.value;
    result.permitFound = true;

    // e약은요에서 효능 정보를 못 가져온 경우 허가정보로 보충
    if (!result.efficacy) {
      const permitParts = [];
      if (item.PRDUCT_TYPE) permitParts.push(`[약효분류] ${item.PRDUCT_TYPE}`);
      if (item.ITEM_INGR_NAME) permitParts.push(`[주성분] ${item.ITEM_INGR_NAME}`);
      if (item.SPCLTY_PBLC) permitParts.push(`[구분] ${item.SPCLTY_PBLC}`);
      if (item.ENTP_NAME) permitParts.push(`[제조사] ${item.ENTP_NAME}`);
      if (permitParts.length > 0) {
        result.efficacy = permitParts.join('\n');
      }
    }

    // 이름 보충
    if (!result.name || result.name === drugName) {
      result.name = item.ITEM_NAME || drugName;
    }
    // 분류명 보충
    if (!result.className && item.PRDUCT_TYPE) {
      result.className = item.PRDUCT_TYPE;
    }
  }

  return result;
}

async function fetchDrugIdentifyInfo(drugName) {
  const params = new URLSearchParams({
    serviceKey: CONFIG.DATA_API_KEY,
    type: 'json',
    numOfRows: '5',
    pageNo: '1',
    item_name: drugName,
  });

  try {
    const url = `${CONFIG.API_ENDPOINTS.DRUG_IDENTIFY}?${params}`;
    const response = await fetch(url);

    if (!response.ok) return null;

    const data = await response.json();
    const items = data.body?.items;

    if (!items || items.length === 0) {
      // Try shorter name (remove dosage info including decimals like 0.1mg)
      const shortName = drugName.replace(/\s*\d+[./]?\d*\s*(밀리그램|mg|밀리리터|ml|마이크로그램|mcg|μg|g|정|캡슐|시럽|산|액|과립)/gi, '').trim();
      if (shortName !== drugName && shortName.length >= 2) {
        return fetchDrugIdentifyInfo(shortName);
      }
      return null;
    }

    // Find best match
    return findBestMatch(items, drugName, 'ITEM_NAME');
  } catch (error) {
    console.warn(`낱알식별 API 조회 실패 (${drugName}):`, error);
    return null;
  }
}

async function fetchDrugEasyInfo(drugName) {
  const params = new URLSearchParams({
    serviceKey: CONFIG.DATA_API_KEY,
    type: 'json',
    numOfRows: '5',
    pageNo: '1',
    itemName: drugName,
  });

  try {
    const url = `${CONFIG.API_ENDPOINTS.DRUG_EASY_INFO}?${params}`;
    const response = await fetch(url);

    if (!response.ok) return null;

    const data = await response.json();
    const items = data.body?.items;

    if (!items || items.length === 0) {
      // Try shorter name (remove dosage info including decimals like 0.1mg)
      const shortName = drugName.replace(/\s*\d+[./]?\d*\s*(밀리그램|mg|밀리리터|ml|마이크로그램|mcg|μg|g|정|캡슐|시럽|산|액|과립)/gi, '').trim();
      if (shortName !== drugName && shortName.length >= 2) {
        return fetchDrugEasyInfo(shortName);
      }
      return null;
    }

    return findBestMatch(items, drugName, 'itemName');
  } catch (error) {
    console.warn(`e약은요 API 조회 실패 (${drugName}):`, error);
    return null;
  }
}

async function fetchDrugPermitInfo(drugName) {
  const params = new URLSearchParams({
    serviceKey: CONFIG.DATA_API_KEY,
    type: 'json',
    numOfRows: '5',
    pageNo: '1',
    item_name: drugName,
  });

  try {
    const url = `${CONFIG.API_ENDPOINTS.DRUG_PERMIT}?${params}`;
    const response = await fetch(url);

    if (!response.ok) return null;

    const data = await response.json();
    const items = data.body?.items;

    if (!items || items.length === 0) {
      // Try shorter name (remove dosage info including decimals like 0.1mg)
      const shortName = drugName.replace(/\s*\d+[./]?\d*\s*(밀리그램|mg|밀리리터|ml|마이크로그램|mcg|μg|g|정|캡슐|시럽|산|액|과립)/gi, '').trim();
      if (shortName !== drugName && shortName.length >= 2) {
        return fetchDrugPermitInfo(shortName);
      }
      return null;
    }

    return findBestMatch(items, drugName, 'ITEM_NAME');
  } catch (error) {
    console.warn(`허가정보 API 조회 실패 (${drugName}):`, error);
    return null;
  }
}

// ─── Helper: Find Best Match ───
function findBestMatch(items, searchName, nameField) {
  if (items.length === 1) return items[0];

  const normalized = searchName.toLowerCase().replace(/\s/g, '');

  // Exact match
  const exact = items.find(item =>
    (item[nameField] || '').toLowerCase().replace(/\s/g, '') === normalized
  );
  if (exact) return exact;

  // Contains match - prefer shorter names (more specific)
  const matches = items.filter(item =>
    (item[nameField] || '').toLowerCase().includes(normalized) ||
    normalized.includes((item[nameField] || '').toLowerCase().replace(/\s/g, ''))
  );

  if (matches.length > 0) {
    matches.sort((a, b) => (a[nameField] || '').length - (b[nameField] || '').length);
    return matches[0];
  }

  return items[0];
}

// ─── Helper: Format Shape ───
function formatShape(item) {
  const parts = [];
  if (item.COLOR_CLASS1) parts.push(item.COLOR_CLASS1);
  if (item.DRUG_SHAPE) parts.push(item.DRUG_SHAPE);
  if (item.FORM_CODE_NAME) parts.push(item.FORM_CODE_NAME);
  if (item.LENG_LONG && item.LENG_SHORT) {
    parts.push(`${item.LENG_LONG}×${item.LENG_SHORT}mm`);
  }
  if (item.PRINT_FRONT) parts.push(`각인: ${item.PRINT_FRONT}`);

  return parts.join(', ') || item.CHART || '';
}

// ─── Helper: Clean HTML tags ───
function cleanHtml(text) {
  if (!text) return '';
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ─── Drug Card Rendering ───
function renderDrugCard(drug, index) {
  dom.drugEmptyState.style.display = 'none';

  const card = document.createElement('div');
  card.className = 'drug-card';
  card.id = `drug-card-${index}`;
  card.style.animationDelay = `${index * 0.1}s`;

  const statusHtml = getStatusHtml(drug);
  const imageHtml = drug.imageUrl
    ? `<img src="${drug.imageUrl}" class="drug-card__image" alt="${drug.name}" onerror="this.style.display='none'">`
    : '';

  // Combine efficacy + caution for the "효능 및 주의사항" field
  const combinedInfo = buildCombinedInfo(drug);
  // Shape description
  const shapeDesc = drug.shape || drug.color || '정보 없음';

  card.innerHTML = `
    <div class="drug-card__header">
      <div class="drug-card__number">
        <span class="drug-card__badge">${index + 1}</span>
        <span class="drug-card__name">${escapeHtml(drug.name)}</span>
        ${statusHtml}
      </div>
      <div class="drug-card__actions">
        <button class="btn btn--secondary btn--sm btn-research" data-index="${index}" title="재검색">🔄</button>
        <button class="btn btn--danger btn--sm btn-remove-drug" data-index="${index}" title="삭제">✕</button>
      </div>
    </div>
    <div class="drug-card__body ${imageHtml ? 'drug-card__body--with-image' : ''}">
      ${imageHtml}
      <div class="drug-card__fields">
        <div class="drug-field">
          <label class="drug-field__label">약품명</label>
          <input type="text" class="drug-field__value" data-field="name" data-index="${index}" value="${escapeHtml(drug.name)}">
        </div>
        <div class="drug-field">
          <label class="drug-field__label">모양</label>
          <input type="text" class="drug-field__value" data-field="shape" data-index="${index}" value="${escapeHtml(shapeDesc)}">
        </div>
        <div class="drug-field">
          <label class="drug-field__label">효능 및 주의사항</label>
          <textarea class="drug-field__value drug-field__value--textarea" data-field="combined" data-index="${index}" rows="4">${escapeHtml(combinedInfo)}</textarea>
        </div>
      </div>
    </div>
  `;

  // Events
  card.querySelector('.btn-remove-drug').addEventListener('click', () => removeDrugCard(index));
  card.querySelector('.btn-research').addEventListener('click', () => researchDrug(index));

  // Sync edits to state
  card.querySelectorAll('.drug-field__value').forEach(el => {
    el.addEventListener('input', (e) => {
      const field = e.target.dataset.field;
      const idx = parseInt(e.target.dataset.index);
      if (field === 'name') state.drugs[idx].name = e.target.value;
      else if (field === 'shape') state.drugs[idx].shape = e.target.value;
      else if (field === 'combined') state.drugs[idx]._combinedInfo = e.target.value;
    });
  });

  dom.drugList.appendChild(card);
}

function getStatusHtml(drug) {
  if (drug.identifyFound && drug.easyInfoFound) {
    return '<span class="status-tag status-tag--found">✓ 조회 완료</span>';
  } else if (drug.identifyFound || drug.easyInfoFound || drug.permitFound) {
    const sources = [];
    if (drug.identifyFound) sources.push('모양');
    if (drug.easyInfoFound) sources.push('효능');
    if (drug.permitFound && !drug.easyInfoFound) sources.push('허가정보');
    return `<span class="status-tag status-tag--partial">△ ${sources.join('+')} 조회</span>`;
  } else {
    return '<span class="status-tag status-tag--not-found">✕ 미조회</span>';
  }
}

function buildCombinedInfo(drug) {
  if (drug._combinedInfo) return drug._combinedInfo;

  const parts = [];

  // e약은요 API에서 가져온 상세 효능 정보
  if (drug.easyInfoFound) {
    if (drug.efficacy) parts.push(`[효능] ${drug.efficacy}`);
    if (drug.usage) parts.push(`[용법용량] ${drug.usage}`);
    if (drug.warning) parts.push(`[경고] ${drug.warning}`);
    if (drug.caution) parts.push(`[주의사항] ${drug.caution}`);
    if (drug.interaction) parts.push(`[상호작용] ${drug.interaction}`);
    if (drug.sideEffect) parts.push(`[부작용] ${drug.sideEffect}`);
    if (drug.storage) parts.push(`[보관법] ${drug.storage}`);
  } else {
    // 허가정보 API 폴백 - 전문의약품 등 e약은요에 미등록된 경우
    if (drug.efficacy) {
      parts.push(drug.efficacy);
    }
    if (!drug.efficacy && drug.className) {
      parts.push(`[약효분류] ${drug.className}`);
    }
    parts.push('');
    parts.push('※ 이 약품은 e약은요 DB에 미등록되어 기본 허가정보만 표시됩니다.');
    parts.push('   상세 효능/주의사항은 직접 입력하거나 약사에게 문의하세요.');
  }

  const combined = parts.join('\n');
  drug._combinedInfo = combined;
  return combined;
}

function removeDrugCard(index) {
  const card = $(`#drug-card-${index}`);
  if (card) {
    card.style.animation = 'fadeInUp 0.3s ease-out reverse';
    setTimeout(() => {
      card.remove();
      state.drugs[index] = null; // Mark as removed
      // Show empty state if no drugs left
      if (state.drugs.filter(Boolean).length === 0) {
        dom.drugEmptyState.style.display = '';
      }
    }, 250);
  }
}

async function researchDrug(index) {
  const drug = state.drugs[index];
  if (!drug) return;

  const nameInput = $(`#drug-card-${index} [data-field="name"]`);
  const newName = nameInput?.value || drug.name;

  // Show searching status
  const card = $(`#drug-card-${index}`);
  if (!card) return;

  const statusEl = card.querySelector('.status-tag');
  if (statusEl) {
    statusEl.className = 'status-tag status-tag--searching';
    statusEl.innerHTML = '<span class="spinner"></span> 재검색 중';
  }

  try {
    const updatedInfo = await lookupDrugInfo(newName);
    state.drugs[index] = updatedInfo;

    // Remove old card and re-render
    card.remove();
    renderDrugCardAt(updatedInfo, index);
    showToast(`✅ "${newName}" 약품 정보가 업데이트되었습니다`, 'success');
  } catch (error) {
    showToast(`❌ 재검색 실패: ${error.message}`, 'error');
  }
}

function renderDrugCardAt(drug, index) {
  // Create new card
  const tempContainer = document.createElement('div');
  dom.drugList.appendChild(tempContainer);

  // Remove temp
  tempContainer.remove();
  renderDrugCard(drug, index);
}

function addDrugCard() {
  const index = state.drugs.length;
  const emptyDrug = {
    name: '',
    shape: '',
    efficacy: '',
    identifyFound: false,
    easyInfoFound: false,
    _combinedInfo: '',
  };
  state.drugs.push(emptyDrug);
  dom.drugEmptyState.style.display = 'none';
  renderDrugCard(emptyDrug, index);
}

// ─── Progress Steps ───
function setStepStatus(step, status) {
  const el = $(`#step-${step}`);
  if (!el) return;

  el.className = `progress-step progress-step--${status}`;

  const indicator = el.querySelector('.progress-step__indicator');
  if (status === 'done') {
    indicator.textContent = '✓';
  } else if (status === 'active') {
    indicator.innerHTML = '<span class="spinner"></span>';
  } else if (status === 'error') {
    indicator.textContent = '✕';
  }
}

// ─── Excel Generation (SheetJS) ───
function downloadExcel() {
  // Gather current data from inputs
  const patientInfo = {
    name: dom.patientName.value,
    ltcNumber: dom.patientLtcNumber.value,
    prescriptionDate: dom.prescriptionDate.value,
    hospitalName: dom.hospitalName.value,
  };

  const drugs = state.drugs.map((drug, index) => {
    if (!drug) return null;
    const card = $(`#drug-card-${index}`);
    if (!card) return drug;
    return {
      ...drug,
      name: card.querySelector('[data-field="name"]')?.value || drug.name,
      shape: card.querySelector('[data-field="shape"]')?.value || drug.shape || '',
      combinedInfo: card.querySelector('[data-field="combined"]')?.value || drug._combinedInfo || '',
    };
  }).filter(Boolean);

  try {
    generateExcel(patientInfo, drugs);
    showToast('📥 복약일지.xlsx 다운로드가 시작되었습니다', 'success');
  } catch (error) {
    console.error('Excel generation error:', error);
    showToast(`❌ 엑셀 생성 오류: ${error.message}`, 'error');
  }
}

function generateExcel(patient, drugs) {
  const wb = XLSX.utils.book_new();

  // Build worksheet data matching the original template:
  // Row 0: "복 약 일 지" (title, merged A:D)
  // Row 1: 수급자명 | (value) | 장기요양번호/등급 | (value)
  // Row 2: 조제일자 | (value) | 처방의료기관    | (value)
  // Row 3: 약품명   | 모양    | 효능 및 주의사항 | (merged with col C)
  // Row 4+: (drug name) | (shape) | (efficacy & cautions, merged C:D)
  const wsData = [];

  // Row 0: Title
  wsData.push(['복 약 일 지', '', '', '']);

  // Row 1: Patient info line 1
  wsData.push(['수급자명', patient.name, '장기요양번호/등급', patient.ltcNumber]);

  // Row 2: Patient info line 2
  wsData.push(['조제일자', patient.prescriptionDate, '처방의료기관', patient.hospitalName]);

  // Row 3: Drug table header
  wsData.push(['약품명', '모양', '효능 및 주의사항', '']);

  // Row 4+: Drug data
  drugs.forEach((drug) => {
    wsData.push([
      drug.name || '',
      drug.shape || '',
      drug.combinedInfo || drug._combinedInfo || '',
      '',
    ]);
  });

  // Add empty rows if less than 5 drugs (match template minimum)
  const minRows = 5;
  while (wsData.length - 4 < minRows) {
    wsData.push(['', '', '', '']);
  }

  // Create worksheet
  const ws = XLSX.utils.aoa_to_sheet(wsData);

  // Column widths (A=약품명, B=모양, C+D=효능 및 주의사항)
  ws['!cols'] = [
    { wch: 22 },  // A: 약품명 / 라벨
    { wch: 20 },  // B: 모양 / 값
    { wch: 30 },  // C: 효능 및 주의사항 (part 1) / 라벨
    { wch: 30 },  // D: 효능 및 주의사항 (part 2) / 값
  ];

  // Merges
  const merges = [
    // Title: merge A1:D1
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
    // Drug header: merge "효능 및 주의사항" C4:D4
    { s: { r: 3, c: 2 }, e: { r: 3, c: 3 } },
  ];

  // Merge "효능 및 주의사항" cells for each drug row (C:D)
  for (let i = 0; i < wsData.length - 4; i++) {
    merges.push({ s: { r: 4 + i, c: 2 }, e: { r: 4 + i, c: 3 } });
  }

  ws['!merges'] = merges;

  // Row heights
  const rows = [];
  rows.push({ hpt: 36 });  // Title row
  rows.push({ hpt: 24 });  // Patient row 1
  rows.push({ hpt: 24 });  // Patient row 2
  rows.push({ hpt: 24 });  // Drug header
  // Drug data rows - taller for multiline content
  for (let i = 4; i < wsData.length; i++) {
    rows.push({ hpt: 72 });
  }
  ws['!rows'] = rows;

  XLSX.utils.book_append_sheet(wb, ws, '복약일지');

  // Generate filename with date
  const dateStr = patient.prescriptionDate || new Date().toISOString().slice(0, 10);
  const fileName = `MedicationDiary_${dateStr}.xlsx`;

  console.log('Generating Excel file:', fileName);

  // Blob 생성 (array 타입으로 생성 - 크롬 호환성 최우선)
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  // 1순위: FileSaver.js saveAs (가장 안정적, 크롬 다운로드 정책 우회)
  if (typeof saveAs === 'function') {
    console.log('Using FileSaver.js saveAs');
    saveAs(blob, fileName);
    return;
  }

  // 2순위: Blob URL + <a> click (FileSaver 미로드 시 폴백)
  console.log('FileSaver not available, using Blob URL download');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();

  // Chrome은 revokeObjectURL을 클릭 직후 호출하면 다운로드가 취소될 수 있으므로 지연 처리
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);
}

// ─── Toast Notifications ───
function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.textContent = message;
  dom.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(40px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// ─── Utility ───
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ─── Start ───
document.addEventListener('DOMContentLoaded', init);
