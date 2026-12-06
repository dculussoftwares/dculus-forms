jest.mock('@apollo/client/react', () => ({ useQuery: jest.fn(() => ({ data: undefined })) }));
jest.mock('@apollo/client', () => ({ gql: (strings: TemplateStringsArray) => strings.join('') }));

import { analyticsIdentityKey, buildAnalyticsIdentity } from '../useProductAnalyticsIdentity';

describe('buildAnalyticsIdentity', () => {
  const user = { id: 'u1', name: 'Ada King Lovelace', email: 'ada@example.com' };
  const organization = {
    id: 'o1',
    name: 'Acme',
    members: [
      { role: 'member', user: { id: 'u2' } },
      { role: 'owner', user: { id: 'u1' } },
    ],
  };

  it('puts email and name on the profile and only ids/plan in the event context', () => {
    expect(buildAnalyticsIdentity(user, organization, 'starter')).toEqual({
      traits: {
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'King Lovelace',
        properties: { organization_id: 'o1', organization_name: 'Acme', role: 'owner', plan: 'starter' },
      },
      context: { organization_id: 'o1', plan: 'starter' },
    });
  });

  it('works before the organization or plan has loaded', () => {
    expect(buildAnalyticsIdentity({ id: 'u1', name: '', email: null }, null, undefined)).toEqual({
      traits: {
        email: null,
        properties: { organization_id: undefined, organization_name: undefined, role: undefined, plan: undefined },
      },
      context: { organization_id: undefined, plan: undefined },
    });
  });
});

describe('analyticsIdentityKey', () => {
  it('differs for two users with identical profile traits', () => {
    const traits = buildAnalyticsIdentity({ id: 'u1', name: 'Same', email: null }, null, undefined).traits;
    expect(analyticsIdentityKey('u1', traits)).not.toBe(analyticsIdentityKey('u2', traits));
    expect(analyticsIdentityKey('u1', traits)).toBe(analyticsIdentityKey('u1', { ...traits }));
  });
});
