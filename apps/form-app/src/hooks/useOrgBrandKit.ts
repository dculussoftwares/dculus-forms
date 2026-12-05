import { useCallback, useMemo } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { sanitizeDesignTokens } from '@dculus/types';
import { unlinkTokens } from '@dculus/types/brandKit.js';
import type { FormDesignTokens } from '@dculus/types';
import { useAuthContext } from '../contexts/AuthContext';
import {
  CREATE_ORGANIZATION_BRAND_KIT,
  DELETE_ORGANIZATION_BRAND_KIT,
  GET_ORGANIZATION_BRAND_SETTINGS,
  SET_DEFAULT_BRAND_KIT,
  SET_FORM_BRAND_KIT,
  SET_ORGANIZATION_BRAND_LOCK,
  UPDATE_ORGANIZATION_BRAND_KIT,
} from '../graphql/brandKit';

export interface BrandKit {
  id: string;
  organizationId: string;
  name: string;
  isDefault: boolean;
  /** Sanitized, never carrying a `kitId`. */
  tokens: FormDesignTokens | undefined;
  thankYouContent: string | null;
  emailSenderName: string | null;
  sourceUrl: string | null;
  logoUrl: string | null;
  logoDarkUrl: string | null;
  markUrl: string | null;
  linkedFormCount: number;
  updatedAt: string;
}

export interface BrandKitInput {
  name?: string;
  tokens?: FormDesignTokens;
  thankYouContent?: string | null;
  emailSenderName?: string | null;
  sourceUrl?: string | null;
}

interface BrandSettingsData {
  organizationBrandSettings: {
    organizationId: string;
    locked: boolean;
    kits: Array<Omit<BrandKit, 'tokens'> & { tokens: unknown }>;
  };
}

/**
 * Organisation brand kits: any member can read them; only owners can change
 * them. `kitTokens` is the default kit's look (what new forms start with).
 */
export function useOrgBrandKit() {
  const { activeOrganization, user } = useAuthContext();
  const organizationId: string | undefined = activeOrganization?.id;
  const isOwner =
    activeOrganization?.members?.find((m: any) => m.user.id === user?.id)?.role === 'owner';

  const { data, loading, refetch } = useQuery<BrandSettingsData>(GET_ORGANIZATION_BRAND_SETTINGS, {
    variables: { organizationId },
    skip: !organizationId,
  });
  // errorPolicy 'none': the client default ('all') resolves failed mutations,
  // which would let callers report success for a rejected change
  const mutationOptions = { refetchQueries: [GET_ORGANIZATION_BRAND_SETTINGS], errorPolicy: 'none' as const };
  const [createMutation, { loading: creating }] = useMutation<{ createOrganizationBrandKit: { id: string } }>(
    CREATE_ORGANIZATION_BRAND_KIT,
    mutationOptions
  );
  const [updateMutation, { loading: updating }] = useMutation(UPDATE_ORGANIZATION_BRAND_KIT, mutationOptions);
  const [deleteMutation, { loading: deleting }] = useMutation(DELETE_ORGANIZATION_BRAND_KIT, mutationOptions);
  const [defaultMutation] = useMutation(SET_DEFAULT_BRAND_KIT, mutationOptions);
  const [lockMutation, { loading: locking }] = useMutation(SET_ORGANIZATION_BRAND_LOCK, mutationOptions);
  const [formKitMutation, { loading: linking }] = useMutation(SET_FORM_BRAND_KIT, mutationOptions);

  const kits: BrandKit[] = useMemo(
    () =>
      (data?.organizationBrandSettings?.kits ?? []).map((kit) => ({
        ...kit,
        tokens: unlinkTokens(sanitizeDesignTokens(kit.tokens)),
      })),
    [data]
  );
  const defaultKit = kits.find((kit) => kit.isDefault) ?? kits[0];
  const locked = data?.organizationBrandSettings?.locked ?? false;

  const createKit = useCallback(
    async (input: BrandKitInput, makeDefault = false) => {
      if (!organizationId) return undefined;
      const result = await createMutation({ variables: { organizationId, input, makeDefault } });
      return result.data?.createOrganizationBrandKit?.id;
    },
    [organizationId, createMutation]
  );

  const updateKit = useCallback(
    async (id: string, input: BrandKitInput) => {
      await updateMutation({ variables: { id, input } });
    },
    [updateMutation]
  );

  const deleteKit = useCallback(async (id: string) => {
    await deleteMutation({ variables: { id } });
  }, [deleteMutation]);

  const setDefaultKit = useCallback(async (id: string) => {
    await defaultMutation({ variables: { id } });
  }, [defaultMutation]);

  const setLocked = useCallback(
    async (next: boolean, applyToUnlinkedForms = false) => {
      if (!organizationId) return;
      await lockMutation({ variables: { organizationId, locked: next, applyToUnlinkedForms } });
    },
    [organizationId, lockMutation]
  );

  /** Links a form to a kit, or unlinks it (`kitId` null) keeping its current look. */
  const setFormKit = useCallback(
    async (formId: string, kitId: string | null) => {
      await formKitMutation({ variables: { formId, kitId } });
    },
    [formKitMutation]
  );

  return {
    organizationId,
    isOwner,
    loading,
    busy: creating || updating || deleting || locking || linking,
    kits,
    defaultKit,
    kitTokens: defaultKit?.tokens,
    locked,
    refetch,
    createKit,
    updateKit,
    deleteKit,
    setDefaultKit,
    setLocked,
    setFormKit,
  };
}
