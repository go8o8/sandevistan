// Korean / English text for the whole page: parameter names and tooltips, groups, buttons, messages.
// The language is kept in this browser (not part of the parameter defaults).

const LANG_KEY = 'sandevistan-web-lang';

let lang = 'ko';
try {
  const saved = localStorage.getItem(LANG_KEY);
  lang = saved === 'ko' || saved === 'en' ? saved : (navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
} catch (e) { /* storage unavailable */ }

export function getLang() { return lang; }
export function setLang(l) {
  if (l !== 'ko' && l !== 'en') return;
  lang = l;
  try { localStorage.setItem(LANG_KEY, l); } catch (e) { /* ignore */ }
  applyStatic();
}

// ---------------------------------------------------------------- groups
const GROUP_TEXT = {
  trigger: {
    ko: ['발동', '눈썹을 찌푸리면 산데비스탄 모드가 켜집니다.'],
    en: ['Trigger', 'Frown (pull your brows together) to start the Sandevistan mode.'],
  },
  trail: {
    ko: ['잔상', '모드가 켜져 있는 동안 일정한 간격으로 내 모습을 찍어 잔상으로 남깁니다.'],
    en: ['Afterimages', 'While the mode is on, your figure is captured at a fixed interval and left behind as afterimages.'],
  },
  look: {
    ko: ['색과 효과', '잔상의 색, 배경의 초록빛, 마스크 오류 글리치를 정합니다.'],
    en: ['Colour & Effects', 'Afterimage colours, the green background tint and the mask error glitch.'],
  },
  mask: {
    ko: ['사람 마스크', 'AI 사람 인식과 학습한 배경과의 색 차이를 합쳐 사람 윤곽을 잘라냅니다.'],
    en: ['Person Mask', 'Cuts out the person by combining AI person detection with the colour difference from the learned background.'],
  },
  hand: {
    ko: ['손 마스크', '손을 따로 인식해서 손가락 마디 위치로 손 모양을 다시 그립니다.'],
    en: ['Hand Mask', 'Hands are tracked separately and redrawn from the finger joint positions.'],
  },
  sound: {
    ko: ['사운드', '발동, 종료, 사이버사이코 소리입니다. 소리마다 볼륨을 따로 정하고 파일을 바꿀 수 있습니다.'],
    en: ['Sound', 'Start, end and cyberpsycho sounds. Each has its own volume and can be replaced with your own file.'],
  },
  psychosis: {
    ko: ['사이버사이코시스 눈', '산데비스탄을 여러 번 쓰면 켜지는 사이버사이코 모드와, 그동안 눈이 복제되고 늘어나는 글리치입니다.'],
    en: ['Cyberpsychosis Eyes', 'The cyberpsycho mode (started by using Sandevistan several times) and its eye glitch: copies of your eyes appear, drift and stretch.'],
  },
};

// ---------------------------------------------------------------- parameters: [name, tooltip]
const PARAM_TEXT = {
  threshold: {
    ko: ['산데비스탄 발동 기준 (찌푸림)', '눈썹 찌푸림이 이 값을 넘으면 산데비스탄이 켜집니다. 위의 눈썹 찌푸림 막대의 흰 선이 이 값입니다. 낮을수록 살짝만 찌푸려도 켜집니다.'],
    en: ['Sandevistan Trigger (Frown)', 'Sandevistan starts when your frown goes above this value (the white line on the Frown bar above). Lower = a slight frown is enough.'],
  },
  duration: {
    ko: ['지속 시간 (초)', '산데비스탄 모드가 켜져 있는 시간입니다. 발동 소리가 더 길면 소리가 끝날 때까지 늘어납니다.'],
    en: ['Duration (s)', 'How long the Sandevistan mode stays on. If the start sound is longer, the mode lasts until it ends.'],
  },
  stampInterval: {
    ko: ['잔상 간격 (초)', '잔상을 하나씩 남기는 시간 간격입니다. 작을수록 잔상이 촘촘해집니다.'],
    en: ['Afterimage Interval (s)', 'Time between two afterimages. Smaller = denser afterimages.'],
  },
  trailAlpha: {
    ko: ['잔상 불투명도', '잔상이 얼마나 진하게 보일지 정합니다. 1이면 완전히 불투명합니다.'],
    en: ['Afterimage Opacity', 'How solid the afterimages look. 1 = fully opaque.'],
  },
  exitDelay: {
    ko: ['사라짐 지연 (초)', '발동 소리가 끝난 뒤 이만큼 기다렸다가 종료 소리와 함께 잔상이 사라지기 시작합니다. 음수면 더 일찍 사라집니다.'],
    en: ['Vanish Delay (s)', 'After the start sound ends, wait this long before the afterimages start to vanish (with the end sound). Negative = earlier.'],
  },
  exitTime: {
    ko: ['사라지는 시간 (초)', '잔상이 생긴 순서대로 모두 사라지는 데 걸리는 시간입니다.'],
    en: ['Vanish Time (s)', 'How long it takes for all afterimages to disappear, oldest first.'],
  },
  tint: {
    ko: ['잔상 색 입히기', '잔상을 색으로 물들이는 정도입니다. 0이면 원래 색, 1이면 완전히 색으로 바뀝니다.'],
    en: ['Afterimage Tint', 'How strongly afterimages are coloured. 0 = original colours, 1 = fully coloured.'],
  },
  hueStart: {
    ko: ['시작 색상', '첫 잔상의 색상(색상환 위치)입니다. 0과 1은 빨강, 0.33은 초록, 0.66은 파랑입니다.'],
    en: ['Start Hue', 'Hue of the first afterimage on the colour wheel. 0 and 1 = red, 0.33 = green, 0.66 = blue.'],
  },
  hueSpeed: {
    ko: ['색상 변화 속도', '잔상이 하나씩 생길 때마다 색상이 바뀌는 정도입니다. 0이면 모든 잔상이 같은 색입니다.'],
    en: ['Hue Shift Speed', 'How much the hue changes from one afterimage to the next. 0 = all afterimages have the same colour.'],
  },
  smearGlitch: {
    ko: ['오류 글리치', '발동 중 마스크가 잘못된 부분(몸 안의 구멍, 몸 밖의 얼룩, 움직일 때 남는 자국)을 잔상 색 계열의 가로 줄무늬와 작은 점으로 바꿔, 지직거리며 계속 움직이게 합니다. 잔상의 잘못된 부분도 같은 글리치로 계속 지직거립니다. 정상적인 윤곽은 그대로입니다. 값이 낮을수록 줄무늬가 성기고, 0이면 끕니다.'],
    en: ['Error Glitch', 'During the mode, the wrong parts of the mask (holes in the body, specks outside it, smears while moving) turn into crackling horizontal streaks and specks in the afterimage colours. Wrong parts of afterimages keep crackling the same way. Correct outlines stay as they are. Lower = sparser streaks, 0 = off.'],
  },
  glitchBlock: {
    ko: ['글리치 크기 (px)', '오류 글리치 줄무늬의 굵기와 길이, 점의 크기 기준입니다. 클수록 굵고 긴 줄이 됩니다.'],
    en: ['Glitch Size (px)', 'Base size of the error glitch: thickness and length of the streaks and size of the specks. Larger = thicker, longer streaks.'],
  },
  pastel: {
    ko: ['파스텔 톤', '잔상과 오류 글리치의 색에 흰색을 섞어 부드러운 파스텔 톤으로 만듭니다. 0이면 선명한 원색, 1이면 가장 연한 파스텔입니다.'],
    en: ['Pastel Tone', 'Mixes white into the afterimage and error glitch colours for a soft pastel look. 0 = vivid pure colours, 1 = the softest pastel.'],
  },
  greenStrength: {
    ko: ['배경 초록빛', '발동 중 멈춘 배경을 초록빛으로 물들이는 정도입니다. 0이면 원래 색입니다.'],
    en: ['Background Green', 'How green the frozen background turns during the mode. 0 = original colours.'],
  },
  debugView: {
    ko: ['디버그 화면', '마스크와 배경이 어떻게 인식되는지 확인하는 화면입니다. 평소에는 끄기로 두세요.'],
    en: ['Debug View', 'Shows how the mask and background are seen, for checking. Keep it off normally.'],
  },
  colorTol: {
    ko: ['몸 색 차이 기준', '몸 윤곽 근처에서 학습한 배경과 이만큼 이상 색이 달라야 사람으로 봅니다. 그림자나 배경이 붙으면 올리고, 배경과 비슷한 색의 옷이 깎이면 내리세요.'],
    en: ['Body Colour Tolerance', 'Near the body outline, a pixel counts as the person only if it differs this much from the learned background. Raise it if shadows or background stick to you; lower it if clothes similar to the background get cut.'],
  },
  edgeSmooth: {
    ko: ['윤곽 다듬기 (px)', '이 크기보다 작은 울퉁불퉁함과 작은 구멍을 펴서 윤곽을 매끄럽게 합니다. 너무 크면 좁은 손가락 사이가 메워질 수 있습니다.'],
    en: ['Edge Smoothing (px)', 'Smooths out bumps and small holes smaller than this. Too large may fill narrow gaps between fingers.'],
  },
  antiShake: {
    ko: ['떨림 방지', '가만히 있을 때 마스크 경계가 떨리지 않게 잡아 둡니다. 실제로 움직인 곳은 바로 따라갑니다. 0이면 끕니다.'],
    en: ['Anti-Shake', 'Holds the mask edge still while you stand still. Parts that really move follow at once. 0 = off.'],
  },
  edgeFeather: {
    ko: ['윤곽 흐림 (px)', '사람 윤곽을 안쪽으로 이만큼 부드럽게 흐립니다. 바깥으로는 번지지 않습니다. 0이면 선명합니다.'],
    en: ['Edge Feather (px)', 'Softens the person outline inward by this much. It does not spread outward. 0 = sharp.'],
  },
  maskShrink: {
    ko: ['마스크 줄이기 (px)', '사람 마스크 전체를 이만큼 안쪽으로 줄입니다. 윤곽 바깥에 배경 테두리가 남을 때 올리세요.'],
    en: ['Mask Shrink (px)', 'Shrinks the whole person mask inward by this much. Raise it if a rim of background stays around you.'],
  },
  handColorTol: {
    ko: ['손 색 차이 기준', '손 부분에만 쓰는 색 차이 기준입니다. 손가락 사이가 잘 안 열리면 내리고, 손가락이 깎이면 올리세요.'],
    en: ['Hand Colour Tolerance', 'Colour tolerance used for the hands only. Lower it if gaps between fingers stay closed; raise it if fingers get cut.'],
  },
  handShrink: {
    ko: ['손 줄이기 (px)', '손 모양을 이만큼 안쪽으로 깎습니다. 음수면 넓힙니다.'],
    en: ['Hand Shrink (px)', 'Shrinks the hand shape inward by this much. Negative = wider.'],
  },
  handWidth: {
    ko: ['손가락 두께', '손가락 마디로 다시 그리는 손가락의 두께 배율입니다.'],
    en: ['Finger Width', 'Thickness multiplier of the fingers redrawn from the joints.'],
  },
  sfxVolume: {
    ko: ['발동 소리 볼륨', '산데비스탄이 켜질 때 나는 소리의 크기입니다. 0이면 소리가 나지 않습니다.'],
    en: ['Start Sound Volume', 'Volume of the sound played when Sandevistan starts. 0 = silent.'],
  },
  offVolume: {
    ko: ['종료 소리 볼륨', '잔상이 사라지기 시작할 때 나는 소리의 크기입니다. 0이면 소리가 나지 않습니다.'],
    en: ['End Sound Volume', 'Volume of the sound played when the afterimages start to vanish. 0 = silent.'],
  },
  psyVolume: {
    ko: ['사이버사이코 소리 볼륨', '사이버사이코 모드가 켜질 때 나는 소리의 크기입니다. 0이면 소리가 나지 않습니다.'],
    en: ['Cyberpsycho Sound Volume', 'Volume of the sound played when the cyberpsycho mode starts. 0 = silent.'],
  },
  psyEnable: {
    ko: ['사이버사이코 눈 글리치 사용', '켜면 사이버사이코 모드 동안 눈 글리치를 보여 줍니다. 끄면 소리만 납니다.'],
    en: ['Cyberpsycho Eye Glitch', 'On: the eye glitch is shown during the cyberpsycho mode. Off: only the sound plays.'],
  },
  psyForce: {
    ko: ['항상 켜기 (미리보기)', '모드와 관계없이 눈 글리치를 계속 보여 줍니다. 눈 글리치 값을 조정할 때 쓰세요.'],
    en: ['Always On (Preview)', 'Shows the eye glitch all the time, for adjusting its settings.'],
  },
  psyHold: {
    ko: ['꺼지는 시간 (초)', '사이버사이코 모드가 끝난 뒤 눈 글리치가 서서히 사라지는 시간입니다.'],
    en: ['Fade-out Time (s)', 'How long the eye glitch takes to fade after the cyberpsycho mode ends.'],
  },
  psyCopies: {
    ko: ['복제 눈 개수', '눈 하나마다 생기는 복제 눈의 개수입니다.'],
    en: ['Eye Copies', 'Number of eye copies per eye.'],
  },
  psySpread: {
    ko: ['복제 범위', '복제 눈이 원래 눈에서 얼마나 멀리 생기는지 정합니다 (눈 크기 기준).'],
    en: ['Copy Spread', 'How far from the real eye the copies appear (relative to the eye size).'],
  },
  psyLife: {
    ko: ['복제 눈 수명 (초)', '복제 눈 하나가 나타났다 사라질 때까지의 시간입니다.'],
    en: ['Copy Lifetime (s)', 'How long one eye copy stays before it disappears.'],
  },
  psyMove: {
    ko: ['복제 눈 이동', '복제 눈이 살아 있는 동안 움직이는 거리입니다.'],
    en: ['Copy Drift', 'How far an eye copy moves while it is visible.'],
  },
  psyStretch: {
    ko: ['늘어남 정도', '눈이 가로나 세로로 늘어나는 최대 정도입니다. 늘어난 눈은 원래보다 작아지지 않습니다.'],
    en: ['Stretch Amount', 'Maximum stretch of an eye, horizontally or vertically. A stretched eye never gets smaller than the original.'],
  },
  psyStretchChance: {
    ko: ['늘어남 확률', '늘어남 모양이 바뀔 때마다 눈이 실제로 늘어날 확률입니다. 0이면 늘어나지 않고, 1이면 항상 늘어납니다.'],
    en: ['Stretch Chance', 'Chance that an eye is stretched each time the stretch changes. 0 = never, 1 = always.'],
  },
  psyStretchRate: {
    ko: ['늘어남 변화 (회/초)', '늘어나는 모양이 1초에 몇 번 새로 바뀌는지 정합니다.'],
    en: ['Stretch Changes / s', 'How many times per second the stretch shape changes.'],
  },
  psyExpand: {
    ko: ['눈 오려내기 확장 (px)', '눈을 오려낼 때 눈 윤곽보다 이만큼 더 넓게 자릅니다. 음수면 더 좁게 자릅니다.'],
    en: ['Eye Cut Expand (px)', 'Cuts the eye this much wider than its outline. Negative = tighter.'],
  },
  psyFeather: {
    ko: ['눈 오려내기 흐림 (px)', '오려낸 눈 가장자리를 부드럽게 하는 정도입니다.'],
    en: ['Eye Cut Softness (px)', 'How soft the edge of the cut-out eye is.'],
  },
  psyFlicker: {
    ko: ['깜빡임', '눈 글리치가 깜빡이는 정도입니다. 0이면 깜빡이지 않습니다.'],
    en: ['Flicker', 'How much the eye glitch flickers. 0 = no flicker.'],
  },
  psyAfter: {
    ko: ['사이버사이코 발동 기준 (사용 횟수)', '산데비스탄을 이 횟수만큼 쓰면 사이버사이코 모드가 켜지고 횟수가 0으로 돌아갑니다.'],
    en: ['Cyberpsycho Trigger (Uses)', 'The cyberpsycho mode starts after Sandevistan has been used this many times, then the count starts over.'],
  },
  psyDuration: {
    ko: ['사이버사이코 지속 시간 (초)', '사이버사이코 모드(눈 글리치)가 켜져 있는 시간입니다.'],
    en: ['Cyberpsycho Duration (s)', 'How long the cyberpsycho mode (eye glitch) stays on.'],
  },
};

const OPTION_TEXT = {
  debugView: {
    none: { ko: '끄기', en: 'Off' },
    mask: { ko: '사람 마스크', en: 'Person mask' },
    plate: { ko: '학습한 배경', en: 'Learned background' },
    bgdiff: { ko: '배경 차이 (학습한 배경과 다른 곳이 밝게)', en: 'Background difference (bright = differs from learned)' },
  },
};

// ---------------------------------------------------------------- other text
const TEXT = {
  // static page
  saveDefaults: { ko: '현재 설정을 기본값으로', en: 'Save Current as Defaults' },
  saveDefaultsTip: { ko: '지금 설정과 직접 고른 소리 파일을 기본값으로 저장합니다. 그 뒤 "모든 값 기본값으로"를 누르면 이 값으로 돌아갑니다.', en: 'Saves the current settings and your chosen sound files as the defaults. "Reset All to Defaults" then returns to these values.' },
  resetParams: { ko: '모든 값 기본값으로', en: 'Reset All to Defaults' },
  resetParamsTip: { ko: '모든 설정을 저장된 기본값으로 되돌립니다.', en: 'Returns every setting to the saved defaults.' },
  panelToggle: { ko: '패널 열기/닫기 (H)', en: 'Open/close panel (H)' },
  pauseBadge: { ko: '❚❚ 정지 · S로 재개', en: '❚❚ Paused · S to resume' },
  intro: { ko: '눈썹을 찌푸리면 산데비스탄 모드가 켜집니다. 배경이 초록빛으로 멈추고, 움직임의 잔상이 남습니다.', en: 'Frown to start the Sandevistan mode. The background freezes in green and your movement leaves afterimages.' },
  introTip: { ko: '시작하면 먼저 배경을 학습합니다. 카메라 화면 밖으로 잠깐 비켜 서서 배경 학습이 100%가 되면 산데비스탄을 쓸 수 있습니다. 학습한 배경과 비교해서 사람 윤곽을 더 깔끔하게 잘라냅니다.', en: 'First the background is learned. Step out of the camera view for a moment; when learning reaches 100% you can use Sandevistan. Comparing with the learned background gives a cleaner person outline.' },
  disclaimer: { ko: 'Cyberpunk 2077과 Cyberpunk: Edgerunners를 바탕으로 만든 비공식 팬 작품이며, CD PROJEKT RED의 승인이나 보증을 받지 않았습니다. Cyberpunk 2077 © CD PROJEKT S.A.', en: 'This is an unofficial fan work based on Cyberpunk 2077 and Cyberpunk: Edgerunners, and is not approved/endorsed by CD PROJEKT RED. Cyberpunk 2077 © CD PROJEKT S.A.' },
  camera: { ko: '카메라', en: 'Camera' },
  defaultCamera: { ko: '기본 카메라', en: 'Default camera' },
  cameraN: { ko: '카메라 {n} (이름은 권한 허용 후 표시)', en: 'Camera {n} (name shown after permission)' },
  camRefresh: { ko: '목록 새로고침', en: 'Refresh list' },
  camRefreshTip: { ko: '카메라 목록 다시 불러오기', en: 'Reload the camera list' },
  startCam: { ko: '카메라로 시작', en: 'Start with Camera' },
  startFile: { ko: '동영상 파일로 테스트', en: 'Test with a Video File' },

  // panel buttons
  soundOn: { ko: '발동 소리 파일', en: 'Start Sound File' },
  soundOff: { ko: '종료 소리 파일', en: 'End Sound File' },
  soundPsy: { ko: '사이버사이코 소리 파일', en: 'Cyberpsycho Sound File' },
  soundReset: { ko: '기본음', en: 'Default' },
  soundDefault: { ko: '기본음', en: 'Default' },
  soundCurrent: { ko: '현재: {name}', en: 'Current: {name}' },
  resetCount: { ko: '횟수 초기화', en: 'Reset Count' },
  saveConfirm: { ko: '지금 설정을 기본값으로 저장할까요? "모든 값 기본값으로"를 누르면 이 값으로 돌아갑니다.', en: 'Save the current settings as the defaults? "Reset All to Defaults" will then return to these values.' },
  savedFile: { ko: '저장됨: defaults.json (배포할 때 같이 올리면 모든 방문자의 기본값)', en: 'Saved: defaults.json (deploy it with the site to make it every visitor\'s default)' },
  savedLocal: { ko: '저장됨: 이 브라우저에만 (start.bat으로 열면 파일로 저장됩니다)', en: 'Saved in this browser only (open with start.bat to save to a file)' },
  saveFail: { ko: '저장하지 못했습니다', en: 'Could not save' },
  soundsSaved: { ko: ' · 소리 파일 {n}개를 기본음으로 저장', en: ' · {n} sound file(s) saved as the default sounds' },
  soundsFail: { ko: ' · 소리 파일은 저장하지 못했습니다 (start.bat으로 서버를 다시 켜 주세요)', en: ' · sound files could not be saved (restart the server with start.bat)' },

  soundOnTip: { ko: '발동 소리로 쓸 오디오 파일을 고릅니다. 이 브라우저에 저장됩니다.', en: 'Choose an audio file for the start sound. It is kept in this browser.' },
  soundOffTip: { ko: '종료 소리로 쓸 오디오 파일을 고릅니다. 이 브라우저에 저장됩니다.', en: 'Choose an audio file for the end sound. It is kept in this browser.' },
  soundPsyTip: { ko: '사이버사이코 소리로 쓸 오디오 파일을 고릅니다. 이 브라우저에 저장됩니다.', en: 'Choose an audio file for the cyberpsycho sound. It is kept in this browser.' },
  soundResetTip: { ko: '직접 고른 소리를 지우고 기본음으로 돌아갑니다.', en: 'Removes your sound file and goes back to the default sound.' },
  resetCountTip: { ko: '산데비스탄 사용 횟수를 0으로 되돌립니다.', en: 'Sets the Sandevistan use count back to 0.' },

  // simple panel
  statusBrow: { ko: '눈썹 찌푸림', en: 'Frown' },
  statusUses: { ko: '사용 횟수', en: 'Uses' },
  statusTip: { ko: '흰 선이 발동 기준입니다. 막대가 흰 선을 넘으면 발동합니다.', en: 'The white line is the trigger level. The mode starts when the bar passes it.' },
  kTrigger: { ko: '발동', en: 'Start' },
  kTriggerTip: { ko: '눈썹을 찌푸리지 않고 바로 산데비스탄을 켭니다.', en: 'Starts Sandevistan right away, without frowning.' },
  kPause: { ko: '화면 정지', en: 'Pause' },
  kResume: { ko: '재개', en: 'Resume' },
  kPauseTip: { ko: '화면과 소리를 멈추거나 다시 재생합니다.', en: 'Pauses or resumes the picture and sound.' },
  kPsy: { ko: '사이버사이코', en: 'Cyberpsycho' },
  kPsyTip: { ko: '사용 횟수와 관계없이 사이버사이코 모드를 바로 켭니다.', en: 'Starts the cyberpsycho mode right away, regardless of the use count.' },
  kRelearn: { ko: '배경 재학습', en: 'Relearn BG' },
  kRelearnTip: { ko: '학습한 배경을 지우고 다시 학습합니다. 카메라 화면 밖으로 비켜 서 주세요.', en: 'Clears the learned background and learns it again. Step out of the camera view.' },
  kPanel: { ko: '패널 닫기', en: 'Hide Panel' },
  kPanelTip: { ko: '이 패널을 숨깁니다. H 키나 오른쪽 위 ☰ 버튼으로 다시 엽니다.', en: 'Hides this panel. Press H or the ☰ button at the top right to open it again.' },
  kFull: { ko: '전체화면', en: 'Fullscreen' },
  kFullTip: { ko: '전체화면으로 바꾸거나 되돌립니다.', en: 'Enters or leaves fullscreen.' },
  advOpen: { ko: '상세 설정 ▾', en: 'Advanced Settings ▾' },
  advClose: { ko: '상세 설정 닫기 ▴', en: 'Hide Advanced Settings ▴' },
  advTip: { ko: '모든 설정을 보여 주거나 숨깁니다.', en: 'Shows or hides all settings.' },

  // learning
  learnDoneLog: { ko: '배경 학습 완료: 산데비스탄을 쓸 수 있습니다.', en: 'Background learned: Sandevistan is ready.' },
  learnNag: { ko: '배경 학습이 끝나야 산데비스탄을 쓸 수 있습니다.', en: 'Sandevistan works only after the background is learned.' },
  learning: { ko: '배경 학습 중 <b>{pct}%</b> · 그대로 화면 밖에 있어 주세요', en: 'Learning background <b>{pct}%</b> · stay out of the picture' },
  learnStepOut: { ko: '배경 학습 <b>{pct}%</b> · 카메라 화면 밖으로 완전히 나가 주세요 (아무도 없는 1.5초 동안 한 번에 학습합니다)', en: 'Background learning <b>{pct}%</b> · step fully out of the camera view (it learns in 1.5 s with nobody in the picture)' },

  // log
  camPermFail: { ko: '카메라 권한/연결 실패 ({name}): {msg}', en: 'Camera permission/connection failed ({name}): {msg}' },
  camFound: { ko: '카메라 {n}개 찾음', en: 'Found {n} camera(s)' },
  camListFail: { ko: '카메라 목록을 불러오지 못했습니다: {msg}', en: 'Could not load the camera list: {msg}' },
  videoFile: { ko: '동영상 파일: {name}', en: 'Video file: {name}' },
  videoOpenFail: { ko: '영상을 열 수 없습니다.', en: 'Cannot open the video.' },
  videoSize: { ko: '영상 {w}×{h}', en: 'Video {w}×{h}' },
  glReady: { ko: 'WebGL2 준비 완료', en: 'WebGL2 ready' },
  mpLoading: { ko: 'MediaPipe 모델 로딩 중…', en: 'Loading MediaPipe models…' },
  poseFail: { ko: 'Pose 모델을 불러오지 못해 기본 방식으로 분리합니다: {msg}', en: 'Could not load the Pose model, using the basic segmenter: {msg}' },
  handFail: { ko: '손 인식 모델을 불러오지 못했습니다: {msg}', en: 'Could not load the hand model: {msg}' },
  modelsReady: { ko: '얼굴 / 사람 인식 준비 완료', en: 'Face / person detection ready' },
  error: { ko: '오류: {msg}', en: 'Error: {msg}' },
  camInfo: { ko: '카메라 {w}×{h}{fps}', en: 'Camera {w}×{h}{fps}' },
  camLowFps: { ko: '이 카메라는 {w}×{h}에서 {want}fps를 지원하지 않아 {fps}fps로 동작합니다.', en: 'This camera does not support {want} fps at {w}×{h}; running at {fps} fps.' },
  camSelected: { ko: '선택한 카메라: {name}', en: 'Selected camera: {name}' },
  camConnecting: { ko: '카메라 연결 중…', en: 'Connecting camera…' },
  camTryOther: { ko: '다른 카메라 시도: {name}', en: 'Trying another camera: {name}' },
  camBusy: { ko: '카메라를 다른 프로그램이 사용 중인 것 같습니다. TouchDesigner, Zoom, OBS, 다른 브라우저 탭 등 카메라를 쓰는 프로그램을 끄고 다시 시작해 주세요.', en: 'The camera seems to be in use by another program. Close programs that use the camera (TouchDesigner, Zoom, OBS, other browser tabs) and try again.' },
  camDenied: { ko: '카메라 권한이 거부되었습니다. 주소창 왼쪽 아이콘에서 카메라를 "허용"으로 바꾼 뒤 새로고침해 주세요.', en: 'Camera permission was denied. Set the camera to "Allow" with the icon left of the address bar, then reload.' },
  camOpenFail: { ko: '카메라를 열 수 없습니다.', en: 'Cannot open the camera.' },

};

// ---------------------------------------------------------------- edited text and order (layout.json)
// layout = { text: { ko: { editKey: text }, en: {...} }, order: { container: [itemId, ...] } }
// edit keys: 't:<TEXT key>', 'p:<param>:label' / ':tip', 'g:<group>:title' / ':desc'
const LAYOUT_DRAFT_KEY = 'sandevistan-web-layout-draft';
let layout = { text: { ko: {}, en: {} }, order: {} };

function cleanLayout(o) {
  const out = { text: { ko: {}, en: {} }, order: {} };
  if (!o || typeof o !== 'object') return out;
  for (const l of ['ko', 'en']) {
    const src = o.text && o.text[l];
    if (src && typeof src === 'object') for (const k in src) if (typeof src[k] === 'string') out.text[l][k] = src[k];
  }
  if (o.order && typeof o.order === 'object') {
    for (const c in o.order) if (Array.isArray(o.order[c])) out.order[c] = o.order[c].filter((x) => typeof x === 'string');
  }
  return out;
}

// layout.json next to index.html, then an unsaved draft from this browser (if any) on top of it.
export async function loadLayout() {
  try {
    const r = await fetch('layout.json', { cache: 'no-store' });
    if (r.ok) layout = cleanLayout(await r.json());
  } catch (e) { /* no file: built-in text and order */ }
  try {
    const d = localStorage.getItem(LAYOUT_DRAFT_KEY);
    if (d) layout = cleanLayout(JSON.parse(d));
  } catch (e) { /* ignore */ }
}
export function layoutData() { return layout; }
export function hasDraft() { try { return !!localStorage.getItem(LAYOUT_DRAFT_KEY); } catch (e) { return false; } }
function keepDraft() { try { localStorage.setItem(LAYOUT_DRAFT_KEY, JSON.stringify(layout)); } catch (e) { /* ignore */ } }
export function dropDraft() { try { localStorage.removeItem(LAYOUT_DRAFT_KEY); } catch (e) { /* ignore */ } }

// Built-in text for an edit key in the current language.
export function baseText(key) {
  const [kind, id, part] = key.split(':');
  if (kind === 't') { const e = TEXT[id]; return e ? (e[lang] ?? e.ko) : ''; }
  if (kind === 'p') { const e = PARAM_TEXT[id]; return e ? e[lang][part === 'tip' ? 1 : 0] : ''; }
  if (kind === 'g') { const e = GROUP_TEXT[id]; return e ? e[lang][part === 'desc' ? 1 : 0] : ''; }
  return '';
}
export function editText(key) {
  const o = layout.text[lang];
  return key in o ? o[key] : baseText(key);
}
export function isEdited(key) { return key in layout.text[lang]; }
export function setEditText(key, value) {
  if (value === null || value === baseText(key)) delete layout.text[lang][key];
  else layout.text[lang][key] = value;
  keepDraft();
}
export function clearLayout() { layout = { text: { ko: {}, en: {} }, order: {} }; keepDraft(); }
export function getOrder(container) { return layout.order[container] || null; }
export function setOrder(container, ids) { layout.order[container] = ids; keepDraft(); }

// Puts the items (children with data-oid) of every container (data-ocont) inside root in the saved order.
export function applyOrder(root) {
  const conts = [...root.querySelectorAll('[data-ocont]')];
  if (root.dataset && root.dataset.ocont) conts.unshift(root);
  for (const c of conts) {
    const saved = layout.order[c.dataset.ocont];
    if (!saved) continue;
    const items = [...c.children].filter((el) => el.dataset.oid);
    const rank = (el) => { const i = saved.indexOf(el.dataset.oid); return i < 0 ? saved.length + items.indexOf(el) : i; };
    items.sort((x, y) => rank(x) - rank(y)).forEach((el) => c.appendChild(el));
  }
}

export function t(key, vars) {
  let s = editText('t:' + key) || (TEXT[key] ? '' : key);
  if (vars) for (const k in vars) s = s.split('{' + k + '}').join(String(vars[k]));
  return s;
}
export function paramText(k) {
  return { label: editText(`p:${k}:label`) || k, tip: editText(`p:${k}:tip`) };
}
export function groupText(id) {
  return { title: editText(`g:${id}:title`) || id, desc: editText(`g:${id}:desc`) };
}
export function optionText(k, v) {
  const e = OPTION_TEXT[k] && OPTION_TEXT[k][v];
  return e ? e[lang] : v;
}

// Fixed page text: elements with data-i18n (text) / data-i18n-title (tooltip).
export function applyStatic() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of document.querySelectorAll('select.langSel')) el.value = lang;
}
