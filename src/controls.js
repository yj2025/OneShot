// 조작표(4단계 ③): 게임이 읽는 입력과 그 안내를 한 곳에서 정한다.
// 메뉴와 일시정지 화면의 안내(controlsHTML), README의 조작 부분(controlsMarkdown, npm run readme)이 이 표에서 만들어진다.
// check의 (안1)~(안3)이 코드가 읽는 입력과 이 표가 같은지, 항목마다 적힌 대로 되는지 본다. 조작을 더하거나 바꾸면 여기부터 고친다.
// input: 키는 event.code 이름(한글 입력 상태나 다른 자판 배열에서도 같은 자리), 마우스는 mouse:move·left·right·wheel
// three.js를 가져오지 않는다(node의 check와 readme 스크립트가 그대로 읽는다)
export const CONTROLS = [
  { id: 'move', input: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], key: 'W A S D', text: '이동' },
  { id: 'look', input: ['mouse:move'], key: '마우스', text: '둘러보기와 조준. 총이 먼저 움직이고 몸과 카메라가 뒤따른다. 조준점은 없다' },
  { id: 'fire', input: ['mouse:left'], key: '좌클릭', text: '발사. 소총은 누르고 있으면 연사, 권총은 한 발씩' },
  { id: 'ads', input: ['mouse:right'], key: '우클릭', text: '누르고 있는 동안 견착 조준. 소총은 4배 조준경을 들여다본다(설정에서 조준경을 빼면 가늠자 구멍과 가늠쇠)' },
  { id: 'reload', input: ['KeyR'], key: 'R', text: '재장전' },
  { id: 'sprint', input: ['ShiftLeft', 'ShiftRight'], key: 'Shift', text: '앞으로 가며 누르고 있으면 달리기' },
  { id: 'slow', input: ['ControlLeft', 'ControlRight'], key: 'Ctrl', text: '천천히 걷기 켜기 / 끄기(누를 때마다 바뀐다). 걷기보다 느리고 발소리가 작아 봇이 가까이에서만 듣는다. 달리면 꺼진다. 눌렀다 바로 뗀다. 플레이는 전체 화면에서 하고, 그동안 Ctrl+W·Ctrl+T·Ctrl+N은 탭을 닫거나 열지 않는다(Chrome·Edge 같은 Chromium 계열. 설정에서 전체 화면을 끄거나, 전체 화면으로 가지 못했거나, 다른 브라우저에서는 탭을 닫으려 할 때 나가기 확인이 뜬다)' },
  { id: 'crouch', input: ['KeyC'], key: 'C', text: '앉기 / 일어서기(누를 때마다 바뀐다)' },
  { id: 'jump', input: ['Space'], key: 'Space', text: '점프. 길게 누를수록 높이 뛴다' },
  { id: 'parkour', input: ['Space'], key: 'Space 두 번', text: '앞의 낮은 벽은 짚고 넘고, 창문과 높은 담은 올라 넘고, 상자와 하역장은 올라선다(0.35초 안에 두 번)' },
  { id: 'weapon', input: ['Digit1', 'Digit2'], key: '1 / 2', text: '소총 / 권총' },
  { id: 'wheel', input: ['mouse:wheel'], key: '마우스 휠', text: '다른 무기로 바꾸기' },
  { id: 'buy', input: ['KeyB'], key: 'B', text: '무기 창 열기 / 닫기. 주무기를 C5 카빈, R47 소총, H17 전투소총 가운데서 고른다. 사격 연습에서는 언제나, 대전에서는 출발 자리에서 첫 발을 쏘기 전까지만 열린다' },
  { id: 'pause', input: ['Escape'], key: 'Esc', text: '일시정지(마우스 잠금이 풀린다). 길게 누르면 전체 화면을 나온다' },
];

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
// 게임 안 안내: 키와 설명을 두 칸으로
export function controlsHTML() {
  return CONTROLS.map((c) => `<div class="k"><b>${esc(c.key)}</b><span>${esc(c.text)}</span></div>`).join('');
}
// README의 조작 부분
export function controlsMarkdown() {
  return ['| 조작 | 하는 일 |', '| --- | --- |', ...CONTROLS.map((c) => `| ${c.key} | ${c.text} |`)].join('\n') + '\n';
}
