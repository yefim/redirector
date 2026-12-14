const timeframe = document.querySelector('#timeframe');
const { from, to } = timeframe.querySelector('form').elements;
from.addEventListener('input', () => {
  to.min = from.value;
});
document.addEventListener('click', (event) => {
  if (!timeframe.contains(event.target)) timeframe.open = false;
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && timeframe.open) {
    timeframe.open = false;
    timeframe.querySelector('summary').focus();
  }
});

const expand = document.querySelector('#expand');
const rows = [...document.querySelectorAll('tbody tr')].reverse();
expand?.addEventListener('click', () => {
  const open = expand.getAttribute('aria-expanded') === 'true';
  expand.setAttribute('aria-expanded', String(!open));
  expand.textContent = open ? `Show all ${rows.length} ${group}s` : 'Show less';
});

const canvas = document.querySelector('canvas');
const group = canvas.dataset.group;
const visits = rows.map((row) => Number(row.dataset.count));
const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  ...(group === 'month' ? { year: 'numeric' } : { day: 'numeric' }),
});
const labels = rows.map((row) => formatter.format(new Date(row.dataset.date)));
const green = '#0b9366';
const types = document.querySelectorAll('.views button');
let chart;

function draw(type) {
  chart?.destroy();
  const line = type === 'line';
  types.forEach((button) =>
    button.setAttribute('aria-pressed', String(button.value === type))
  );
  chart = new Chart(canvas, {
    type,
    data: {
      labels,
      datasets: [
        {
          label: 'Visits',
          data: visits,
          borderColor: green,
          borderWidth: line ? 2.6 : 0,
          borderRadius: 5,
          maxBarThickness: 76,
          cubicInterpolationMode: 'monotone',
          pointRadius:
            rows.length === 1
              ? 5
              : rows.length <= 31 && visits.some(Boolean)
              ? 3.6
              : 0,
          pointBackgroundColor: green,
          pointBorderColor: 'white',
          pointBorderWidth: 1.6,
          pointHoverRadius: 6,
          fill: line,
          backgroundColor({ chart }) {
            if (!line || !chart.chartArea) return green;
            const { top, bottom } = chart.chartArea;
            const gradient = chart.ctx.createLinearGradient(0, top, 0, bottom);
            gradient.addColorStop(0, '#17ae7960');
            gradient.addColorStop(1, '#17ae7906');
            return gradient;
          },
        },
      ],
    },
    options: {
      animation: false,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      color: '#6a776f',
      font: { family: getComputedStyle(document.body).fontFamily },
      scales: {
        x: {
          grid: { display: false },
          border: { color: '#dce5df' },
          ticks: {
            maxRotation: 0,
            padding: 10,
            autoSkipPadding: 30,
            maxTicksLimit: 11,
          },
        },
        y: {
          beginAtZero: true,
          suggestedMax: 4,
          ticks: { precision: 0, maxTicksLimit: 6, padding: 10 },
          grid: { color: '#dee6e1', drawTicks: false },
          border: { display: false, dash: [4, 4] },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: visits.some(Boolean),
          displayColors: false,
          backgroundColor: '#15352a',
          padding: 12,
          callbacks: {
            title: ([item]) => rows[item.dataIndex].cells[0].textContent,
          },
        },
      },
    },
  });
}

types.forEach((button) =>
  button.addEventListener('click', () => draw(button.value))
);
draw('line');
