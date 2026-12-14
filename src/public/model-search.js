{
  const form = document.querySelector('#model-search');
  const feedback = document.querySelector('#model-status');
  const matches = document.querySelector('#model-results');
  const submit = form.querySelector('button');
  const example = document.querySelector('#model-example');
  const description = form.elements.namedItem('description');
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Sofia',
    hour: '2-digit',
    minute: '2-digit',
  });
  const displayMinute = (minute) =>
    `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

  example.addEventListener('click', () => {
    description.value = example.textContent.trim();
    description.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    submit.disabled = true;
    matches.replaceChildren();
    feedback.textContent = 'Checking availability…';
    feedback.classList.add('is-loading');
    try {
      const result = await getJson('/api/halls/model-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: data.get('description'), consent: data.has('consent') }),
      });
      if (result.mode === 'manual') {
        feedback.textContent = result.message;
        return;
      }

      const { criteria } = result;
      const windowLabel = `${displayMinute(criteria.startMinute)}–${displayMinute(criteria.endMinute)}`;
      const summary = `${criteria.date}, ${windowLabel} (Europe/Sofia), at least ${criteria.minCapacity} seats`;
      const requirements = criteria.equipment.length ? `, ${criteria.equipment.join(', ')}` : '';
      feedback.textContent = result.matches.length
        ? `Suggested criteria: ${summary}${requirements}. The slots below are verified against the booking database.`
        : `No slots match the suggested criteria: ${summary}${requirements}. Try the manual filters below.`;
      for (const { hall, slots } of result.matches) {
        const row = document.createElement('li');
        const link = document.createElement('a');
        link.href = `/halls/${hall.id}?${new URLSearchParams({ date: criteria.date })}`;
        link.textContent = hall.name;
        const intervals = slots.map(
          ({ startAt, endAt }) => `${time.format(new Date(startAt))}–${time.format(new Date(endAt))}`,
        );
        row.append(link, ` · ${hall.capacity} seats · ${intervals.join(', ')}`);
        matches.append(row);
      }
    } catch {
      feedback.textContent = 'Search by description could not complete. Use the manual filters below.';
    } finally {
      feedback.classList.remove('is-loading');
      form.elements.namedItem('consent').checked = false;
      submit.disabled = false;
    }
  });
  submit.disabled = false;
}
