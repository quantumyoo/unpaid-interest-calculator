// 못받은 돈 지연이자 계산기
// 규칙: 변제기 다음 날부터 이자 발생(초일 불산입), 1년 365일 일할 계산,
// 일부 변제 시 민법 제479조에 따라 이자 → 원금 순서로 충당,
// 소장 송달일 다음 날부터 소송촉진법 연 12% 적용(선택 시).
(function () {
  const DAY = 86400000;
  const $ = (id) => document.getElementById(id);
  const won = (n) => Math.round(n).toLocaleString('ko-KR') + '원';
  const toNum = (s) => Number(String(s).replace(/[^0-9.]/g, '')) || 0;
  const parseDate = (s) => {
    if (!s) return null;
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const fmt = (t) => {
    const d = new Date(t);
    return d.getUTCFullYear() + '.' + String(d.getUTCMonth() + 1).padStart(2, '0') + '.' + String(d.getUTCDate()).padStart(2, '0');
  };
  const today = () => {
    const n = new Date();
    return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
  };

  const RATE_CAP = 20; // 이자제한법상 최고이자율(연 %)
  const RATE_CAP_MSG = '이자제한법상 최고 연 20%를 넘는 부분은 무효입니다. 실제 청구 가능 금액과 다를 수 있습니다.';
  const NEG_MSG = '음수(-)는 입력할 수 없어요. 받을 금액을 0보다 큰 숫자로 입력해 주세요.';
  const showMsg = (el, msg) => { if (!el) return; el.textContent = msg || ''; el.hidden = !msg; };

  // 금액 입력에 쉼표 표시. 음수(-)는 부호를 조용히 지우지 않고 그대로 남겨 오류로 표시한다.
  function moneyInput(el, errEl) {
    el.addEventListener('input', () => {
      const neg = el.value.includes('-');
      showMsg(errEl, neg ? NEG_MSG : '');
      el.setAttribute('aria-invalid', neg ? 'true' : 'false');
      const v = toNum(el.value);
      el.value = (neg ? '-' : '') + (v ? Math.floor(v).toLocaleString('ko-KR') : '');
    });
  }

  // 직접 입력 이율이 연 20%를 넘으면 경고(계산은 막지 않음)
  function checkCustomRate() {
    const raw = $('customRate').value;
    let msg = '';
    if ($('rateType').value === 'custom') {
      if (raw.includes('-')) msg = '이율은 음수로 입력할 수 없어요.';
      else if (toNum(raw) > RATE_CAP) msg = RATE_CAP_MSG;
    }
    showMsg($('rateWarn'), msg);
  }

  function addPayRow(date = '', amount = '') {
    const row = document.createElement('div');
    row.className = 'pay-row';
    row.innerHTML =
      '<input type="date" class="p-date" aria-label="받은 날">' +
      '<input type="text" inputmode="numeric" class="p-amt" placeholder="받은 금액" aria-label="받은 금액">' +
      '<button type="button" class="del" aria-label="삭제">삭제</button>' +
      '<p class="field-err p-err" role="alert" hidden></p>';
    row.querySelector('.p-date').value = date;
    row.querySelector('.p-amt').value = amount;
    moneyInput(row.querySelector('.p-amt'), row.querySelector('.p-err'));
    row.querySelector('.del').onclick = () => row.remove();
    $('payList').appendChild(row);
  }

  function rateFromSelect() {
    const v = $('rateType').value;
    if (v === 'custom') return toNum($('customRate').value);
    return Number(v);
  }

  function calculate() {
    $('err').textContent = '';
    const principal0 = toNum($('principal').value);
    const due = parseDate($('dueDate').value);
    const end = parseDate($('endDate').value);
    let rate = rateFromSelect();
    const sued = $('sued').checked;
    const served = sued ? parseDate($('servedDate').value) : null;

    if ($('rateType').value === 'custom' && $('customRate').value.includes('-')) return fail('이율은 음수로 입력할 수 없어요.');
    if ($('principal').value.includes('-')) return fail('받을 돈(원금)은 음수로 입력할 수 없어요.');
    if ([...document.querySelectorAll('#payList .p-amt')].some((el) => el.value.includes('-'))) return fail('일부 받은 금액은 음수로 입력할 수 없어요.');
    if (!principal0) return fail('받을 돈(원금)을 입력해 주세요.');
    if (!due || !end) return fail('날짜를 모두 입력해 주세요.');
    if (end <= due) return fail('계산 기준일은 받기로 한 날보다 뒤여야 해요.');
    if (!(rate > 0) || rate > 100) return fail('이율을 확인해 주세요.');
    if (sued && !served) return fail('소장 송달일을 입력하거나 체크를 해제해 주세요.');

    const events = [];
    document.querySelectorAll('#payList .pay-row').forEach((r) => {
      const d = parseDate(r.querySelector('.p-date').value);
      const a = toNum(r.querySelector('.p-amt').value);
      if (d && a) events.push({ t: d, type: 'pay', amount: a });
    });
    if (served && served < end) events.push({ t: Math.max(served, due), type: 'rate', rate: 12 });
    events.push({ t: end, type: 'end' });
    const order = { pay: 0, rate: 1, end: 2 };
    events.sort((a, b) => a.t - b.t || order[a.type] - order[b.type]);

    let principal = principal0, unpaid = 0, totalInterest = 0, totalPaid = 0, cursor = due;
    const rows = [];
    for (const ev of events) {
      if (ev.t > end) break;
      if (ev.t > cursor) {
        const days = Math.round((ev.t - cursor) / DAY);
        const interest = Math.floor(principal * rate / 100 * days / 365);
        if (days > 0 && principal > 0) {
          rows.push({ kind: 'int', from: cursor + DAY, to: ev.t, days, principal, rate, interest });
          unpaid += interest; totalInterest += interest;
        }
        cursor = ev.t;
      }
      if (ev.type === 'pay') {
        let left = ev.amount; totalPaid += ev.amount;
        const toInt = Math.min(left, unpaid); unpaid -= toInt; left -= toInt;
        const toPrin = Math.min(left, principal); principal -= toPrin; left -= toPrin;
        rows.push({ kind: 'pay', t: ev.t, amount: ev.amount, toInt, toPrin, over: left });
      } else if (ev.type === 'rate') {
        rate = ev.rate;
      }
    }
    render({ principal0, principal, unpaid, totalInterest, totalPaid, rows, due, end });
    showMsg($('rWarn'), $('rateType').value === 'custom' && rateFromSelect() > RATE_CAP ? RATE_CAP_MSG : '');
  }

  function fail(msg) {
    showMsg($('rWarn'), '');
    $('err').textContent = msg;
    $('result').classList.remove('show');
  }

  function render(r) {
    $('rTotal').textContent = won(r.principal + r.unpaid);
    $('rPrincipal').textContent = won(r.principal);
    $('rInterest').textContent = won(r.unpaid);
    $('rDays').textContent = Math.round((r.end - r.due) / DAY).toLocaleString('ko-KR') + '일';
    $('rAllInterest').textContent = won(r.totalInterest);
    $('rPaid').textContent = won(r.totalPaid);
    const body = r.rows.map((x) => {
      if (x.kind === 'int') {
        return '<tr><td>' + fmt(x.from) + ' ~ ' + fmt(x.to) + '</td><td>' + x.days + '일</td><td>' + won(x.principal) +
          '</td><td>' + x.rate + '%</td><td>' + won(x.interest) + '</td></tr>';
      }
      let t = '이자 ' + won(x.toInt) + ' · 원금 ' + won(x.toPrin);
      if (x.over > 0) t += ' · 초과 ' + won(x.over);
      return '<tr class="pay"><td>' + fmt(x.t) + ' 일부 받음</td><td colspan="3">' + t + '</td><td>-' + won(x.amount) + '</td></tr>';
    }).join('');
    $('rTable').innerHTML = body;
    $('result').classList.add('show');
    $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('endDate').value = today();
    moneyInput($('principal'), $('principalErr'));
    $('rateType').onchange = () => { $('customWrap').style.display = $('rateType').value === 'custom' ? 'block' : 'none'; checkCustomRate(); };
    $('customRate').addEventListener('input', checkCustomRate);
    $('sued').onchange = () => { $('servedWrap').style.display = $('sued').checked ? 'block' : 'none'; };
    $('addPay').onclick = () => addPayRow();
    $('calcBtn').onclick = calculate;
  });
})();
