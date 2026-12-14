const { hallId } = document.querySelector('main').dataset;
const filters = document.querySelector('#filters');
const date = filters.elements.namedItem('date');
const results = document.querySelector('#results');
const status = document.querySelector('#status');
const equipment = document.querySelector('#equipment');
const time = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Sofia',
  hour: '2-digit',
  minute: '2-digit',
});
let currentRequest;

async function getJson(path, options) {
  const response = await fetch(path, options);
  if (response.status === 401) {
    window.location.assign('/login');
    throw new Error('Sign in to continue.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'The request could not be completed. Try again.');
  return data;
}

function description(hall) {
  const equipmentNames = hall.equipment.map((item) => item.name).join(', ');
  return `${hall.location} · ${hall.capacity} seats${equipmentNames ? ' · ' + equipmentNames : ''}`;
}

function renderHalls(data) {
  if (equipment.elements.length === 0) {
    for (const item of data.equipment) {
      const label = document.createElement('label');
      label.className = 'checkbox';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.name = 'equipment';
      checkbox.value = item.id;
      label.append(checkbox, item.name);
      equipment.append(label);
    }
  }
  for (const hall of data.halls) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    const url = new URL(`/halls/${hall.id}`, window.location.origin);
    if (date.value) url.searchParams.set('date', date.value);
    link.href = url.href;
    link.textContent = hall.name;
    const details = document.createElement('p');
    details.textContent = description(hall);
    row.append(link, details);
    results.append(row);
  }
  status.textContent = data.halls.length
    ? `${data.halls.length} halls found.`
    : 'No halls match these filters. Try another date or adjust the filters.';
}

async function load() {
  currentRequest?.abort();
  currentRequest = new AbortController();
  const { signal } = currentRequest;
  const selectedDate = date.value;
  results.replaceChildren();
  status.textContent = 'Loading…';
  try {
    if (!hallId) {
      const query = new URLSearchParams(new FormData(filters));
      for (const name of ['date', 'minCapacity']) {
        if (!query.get(name)) query.delete(name);
      }
      renderHalls(await getJson(`/api/halls?${query}`, { signal }));
      return;
    }
    const hallPath = `/api/halls/${encodeURIComponent(hallId)}`;
    const hall = await getJson(hallPath, { signal });
    document.querySelector('#page-title').textContent = hall.name;
    const summary = document.querySelector('#hall-description');
    summary.textContent = description(hall);
    summary.hidden = false;
    if (!selectedDate) {
      status.textContent = 'Choose a date to see free times.';
      return;
    }
    const query = new URLSearchParams({ date: selectedDate });
    const { slots } = await getJson(`${hallPath}/availability?${query}`, { signal });
    for (const slot of slots) {
      const row = document.createElement('li');
      const interval = `${time.format(new Date(slot.startAt))}–${time.format(new Date(slot.endAt))}`;
      const button = document.createElement('button');
      button.textContent = `Book ${interval}`;
      button.addEventListener('click', async () => {
        const feedback = document.querySelector('#booking-status');
        button.disabled = true;
        feedback.textContent = 'Booking…';
        try {
          await getJson('/api/bookings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hallId, ...slot }),
          });
          feedback.textContent = `Booking confirmed for ${selectedDate}, ${interval}.`;
          await load();
        } catch (error) {
          feedback.textContent = error.message;
          button.disabled = false;
        }
      });
      row.append(button);
      results.append(row);
    }
    status.textContent = slots.length
      ? 'Free times (Europe/Sofia)'
      : 'No free times for this date. Try another date.';
  } catch (error) {
    if (!signal.aborted) status.textContent = error.message || 'The catalog could not be loaded.';
  }
}

filters.addEventListener('submit', (event) => {
  event.preventDefault();
  load();
});
load();
