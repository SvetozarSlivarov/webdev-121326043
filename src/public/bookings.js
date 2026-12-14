const status = document.querySelector('#status');
const feedback = document.querySelector('#action-status');
const results = document.querySelector('#results');
const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Sofia',
  dateStyle: 'medium',
  timeStyle: 'short',
});

async function bookingRequest(path, options) {
  const response = await fetch(path, options);
  if (response.status === 401) window.location.assign('/login');
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'The request could not be completed. Try again.');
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
      row.className = 'booking-card';
      const heading = document.createElement('h3');
      heading.textContent = booking.hallName;
      const interval = document.createElement('p');
      interval.textContent = dateTime.formatRange(start, end);
      const state = document.createElement('span');
      state.className = 'booking-state';
      state.textContent = booking.status === 'confirmed' ? 'Confirmed' : 'Cancelled';
      row.append(heading, interval, state);
      if (booking.status === 'confirmed' && start.getTime() > Date.now()) {
        const button = document.createElement('button');
        button.textContent = 'Cancel booking';
        button.addEventListener('click', async () => {
          button.disabled = true;
          feedback.textContent = 'Cancelling booking…';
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
    status.textContent = bookings.length
      ? 'Times shown in Europe/Sofia.'
      : 'You have no bookings. Find a hall in the catalog to get started.';
  } catch (error) {
    status.textContent = error.message;
  }
}

loadBookings();
