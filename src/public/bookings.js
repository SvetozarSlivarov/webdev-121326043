const status = document.querySelector('#status');
const feedback = document.querySelector('#action-status');
const results = document.querySelector('#results');
const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Sofia', dateStyle: 'medium', timeStyle: 'short',
});

async function bookingRequest(path, options) {
  const response = await fetch(path, options);
  if (response.status === 401) window.location.assign('/login');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

async function loadBookings() {
  try {
    const bookings = await bookingRequest('/api/bookings');
    results.replaceChildren();
    for (const booking of bookings) {
      const row = document.createElement('li');
      const start = new Date(booking.startAt);
      const end = new Date(booking.endAt);
      row.textContent = `${booking.hallName} · ${dateTime.formatRange(start, end)} · ${booking.status}`;
      if (booking.status === 'confirmed' && start.getTime() > Date.now()) {
        const button = document.createElement('button');
        button.textContent = 'Cancel booking';
        button.addEventListener('click', async () => {
          button.disabled = true;
          try {
            await bookingRequest(`/api/bookings/${booking.id}/cancel`, { method: 'POST' });
            feedback.textContent = 'Booking cancelled.';
            await loadBookings();
          } catch (error) {
            feedback.textContent = error.message;
            button.disabled = false;
          }
        });
        row.append(' ', button);
      }
      results.append(row);
    }
    status.textContent = bookings.length ? 'Times shown in Europe/Sofia.' : 'You have no bookings.';
  } catch (error) {
    status.textContent = error.message;
  }
}

loadBookings();
