import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import AutomationRedirect from '../AutomationRedirect';

const Location = () => {
  const { pathname, search } = useLocation();
  return <p>{pathname + search}</p>;
};

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/dashboard/form/:formId/integrations/*" element={<AutomationRedirect kind="integrations" />} />
        <Route path="/dashboard/form/:formId/automations/:automationId" element={<AutomationRedirect kind="builder" />} />
        <Route path="*" element={<Location />} />
      </Routes>
    </MemoryRouter>
  );

describe('AutomationRedirect', () => {
  it.each(['integrations', 'integrations?open=p1', 'integrations/configure/webhook', 'integrations/p1/edit'])(
    'sends the old %s page to the automations list',
    (page) => {
      open(`/dashboard/form/f1/${page}`);
      expect(screen.getByText('/dashboard/form/f1/builder/automations')).toBeTruthy();
    }
  );

  it('keeps the query of an old automation link', () => {
    open('/dashboard/form/f1/automations/a1?run=r1');
    expect(screen.getByText('/dashboard/form/f1/builder/automations/a1?run=r1')).toBeTruthy();
  });
});
