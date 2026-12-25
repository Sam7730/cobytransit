// "Show my location" for the passenger map. Loaded only when the rider presses
// the button. It asks once (no watching), and the position is returned to the
// page to centre the map and list nearby stops. It is never sent to a server,
// stored, or put in the address bar. tests/navigation.test.mjs enforces this.
const MESSAGES = {
  1: 'Location permission is off for this site. You can allow it in your browser’s site settings.',
  2: 'Your location could not be found. Try again with Wi-Fi or location services turned on.',
  3: 'Finding your location took too long. Please try again.',
};

export function locateOnce() {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !('geolocation' in navigator)) {
      reject(Error('Showing your location needs a secure (https) page and a browser that supports it.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({coords}) => resolve({lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy}),
      error => reject(Error(MESSAGES[error.code] || MESSAGES[2])),
      {enableHighAccuracy: true, timeout: 15000, maximumAge: 60000},
    );
  });
}
