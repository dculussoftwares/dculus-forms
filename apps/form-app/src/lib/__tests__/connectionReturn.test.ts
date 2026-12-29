import { clearConnectionReturn, readConnectionReturn, saveConnectionTrip, strayReturnPath } from '../connectionReturn';

const at = (url: string) => window.history.replaceState(null, '', url);

beforeEach(() => {
  sessionStorage.clear();
  at('/form/1?x=1');
});

test('comes back to the step with the account and what was typed', () => {
  saveConnectionTrip({ path: '/form/1?x=1',  nodeId: 'n1', fields: { fileName: 'Guests' } });
  at('/form/1?x=1#connection=c1');
  expect(readConnectionReturn('n1')).toMatchObject({ connectionId: 'c1', fields: { fileName: 'Guests' } });
  // Another step, or Settings, must not take it.
  expect(readConnectionReturn('n2')).toBeNull();
  expect(readConnectionReturn()).toBeNull();
});

test('clearing removes the fragment and the stored trip, and keeps the query', () => {
  saveConnectionTrip({ path: '/form/1?x=1',  nodeId: 'n1' });
  at('/form/1?x=1#connection_error=expired');
  clearConnectionReturn();
  expect(window.location.href).toMatch(/\/form\/1\?x=1$/);
  expect(sessionStorage).toHaveLength(0);
});

test('leaves an unrelated fragment alone', () => {
  at('/form/1#section');
  clearConnectionReturn();
  expect(window.location.hash).toBe('#section');
});

test('ignores a link this tab did not ask for', () => {
  at('/form/1?x=1#connection=c1');
  expect(readConnectionReturn('n1')).toBeNull();
  saveConnectionTrip({ path: '/form/1?x=1',  nodeId: 'n1' });
  at('/form/2#connection=c1');
  expect(readConnectionReturn('n1')).toBeNull();
});

test.each(['expired', 'invalid_state'])('%s on the home page leads back to where the user left', (code) => {
  saveConnectionTrip({ path: '/form/1?x=1',  nodeId: 'n1' });
  at(`/#connection_error=${code}`);
  expect(strayReturnPath()).toBe(`/form/1?x=1#connection_error=${code}`);
});

test('the home page is otherwise left alone', () => {
  at('/#connection_error=expired');
  expect(strayReturnPath()).toBeNull();
  saveConnectionTrip({ path: '/form/1?x=1' });
  at('/#connection=c1');
  expect(strayReturnPath()).toBeNull();
  sessionStorage.setItem('dculus:connection-trip', JSON.stringify({ path: 'https://evil.example' }));
  at('/#connection_error=expired');
  expect(strayReturnPath()).toBeNull();
});
