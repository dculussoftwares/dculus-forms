import { useQuery } from '@apollo/client/react';
import { GET_STEP_STATES, type StepState } from '../../../graphql/connections';

/** File and missing responses of every published spreadsheet step of an automation. */
export function useStepStates(automationId: string | null | undefined) {
  const { data, loading, refetch } = useQuery(GET_STEP_STATES, {
    variables: { automationId: automationId ?? '' },
    skip: !automationId,
    fetchPolicy: 'cache-and-network',
  });
  const states: StepState[] = data?.automationStepStates ?? [];
  return { states, isOn: data?.automation?.status === 'ACTIVE', isReady: !!data, loading, refetch };
}
