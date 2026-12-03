import { Given, When, Then } from '@cucumber/cucumber';
import { CustomWorld } from '../support/world';
import { expect, expectDefined, expectEqual } from '../utils/expect-helper';

interface DeletionState {
  adminToken?: string;
  ownerId?: string;
  ownerEmail?: string;
  organizationId?: string;
  response?: { status: number; data: any };
}

const state = (world: CustomWorld): DeletionState => {
  if (!world.sharedTestData.has('userDeletion')) world.sharedTestData.set('userDeletion', {});
  return world.sharedTestData.get('userDeletion') as DeletionState;
};

Given('a super admin is signed in', async function (this: CustomWorld) {
  expectDefined(this.currentUser, 'The organization owner must be created first');
  expectDefined(this.currentOrganization, 'The owner organization must be created first');
  const s = state(this);
  // Remember the owner before the admin becomes the signed-in user elsewhere.
  s.ownerId = this.currentUser.id;
  s.ownerEmail = this.currentUser.email;
  s.organizationId = this.currentOrganization.id;
  const email = `superadmin+${Date.now()}@test.com`;
  const password = 'SuperAdminPass123!';
  const { user } = await this.authUtils.createSuperAdmin(email, password, 'Super Admin');
  // createSuperAdmin's role upgrade is best-effort; grant it in the test database,
  // then sign in again so the new session carries the role.
  await this.prisma.user.update({ where: { id: user.id }, data: { role: 'superAdmin' } });
  const { token } = await this.authUtils.signInUser(email, password);
  s.adminToken = token;
});

When('the super admin deletes the organization owner', async function (this: CustomWorld) {
  const s = state(this);
  expectDefined(s.adminToken, 'Super admin must be signed in');
  const response = await this.authUtils.axiosInstance.post(
    '/api/auth/admin/remove-user',
    { userId: s.ownerId },
    { headers: { Authorization: `Bearer ${s.adminToken}` }, validateStatus: () => true }
  );
  s.response = { status: response.status, data: response.data };
});

Then('the deletion is refused with a message containing {string}', function (this: CustomWorld, text: string) {
  const { response } = state(this);
  expectDefined(response, 'A deletion must have been attempted');
  expectEqual(response.status, 400, `Expected a refusal, got ${response.status}: ${JSON.stringify(response.data)}`);
  expect(String(response.data?.message ?? '').includes(text), `Message "${response.data?.message}" should contain "${text}"`);
});

Then('the deletion succeeds', function (this: CustomWorld) {
  const { response } = state(this);
  expectDefined(response, 'A deletion must have been attempted');
  expectEqual(response.status, 200, `Expected success, got ${response.status}: ${JSON.stringify(response.data)}`);
});

Then('the organization owner can still sign in with password {string}', async function (this: CustomWorld, password: string) {
  const { ownerEmail } = state(this);
  expectDefined(ownerEmail, 'Owner email must be known');
  // Fails if better-auth removed the credential account before the refusal.
  const { user } = await this.authUtils.signInUser(ownerEmail, password);
  expectEqual(user.email, ownerEmail, 'Signed-in user should be the owner');
});

Then('the organization owner no longer exists', async function (this: CustomWorld) {
  const { ownerId } = state(this);
  const user = await this.prisma.user.findUnique({ where: { id: ownerId } });
  expect(user === null, 'The deleted user should be gone');
});

Then("the owner's organization still exists", async function (this: CustomWorld) {
  const { organizationId } = state(this);
  const organization = await this.prisma.organization.findUnique({ where: { id: organizationId } });
  expect(organization !== null, 'The organization should be kept');
});

Then("the owner's organization no longer exists", async function (this: CustomWorld) {
  const { organizationId } = state(this);
  const organization = await this.prisma.organization.findUnique({ where: { id: organizationId } });
  expect(organization === null, 'The organization of the last member should be deleted');
});
