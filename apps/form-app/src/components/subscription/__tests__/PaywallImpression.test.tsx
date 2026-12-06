import { StrictMode } from 'react';
import { render } from '@testing-library/react';

jest.mock('../../../lib/upgradeAnalytics', () => ({ trackPaywallShown: jest.fn() }));

import { trackPaywallShown } from '../../../lib/upgradeAnalytics';
import { PaywallImpression } from '../PaywallImpression';

describe('PaywallImpression', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sends one paywall_shown per appearance under StrictMode', () => {
    const { unmount } = render(
      <StrictMode>
        <PaywallImpression gate="ai_credits" surface="ai_editor" />
      </StrictMode>
    );
    expect(trackPaywallShown).toHaveBeenCalledTimes(1);
    expect(trackPaywallShown).toHaveBeenCalledWith('ai_credits', 'ai_editor');

    unmount();
    render(
      <StrictMode>
        <PaywallImpression gate="ai_credits" surface="ai_editor" />
      </StrictMode>
    );
    expect(trackPaywallShown).toHaveBeenCalledTimes(2);
  });
});
