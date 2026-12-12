import React from 'react';
import { Empty, Screen } from '../components/ui';
import type { RootScreenProps } from '../navigation/types';

/** Go Dutch: splitting a bill with people. Empty for now; the feature comes later. */
export function GoDutchScreen(_props: RootScreenProps<'GoDutch'>) {
  return (
    <Screen>
      <Empty icon="split" title="Go Dutch" text="Coming soon" />
    </Screen>
  );
}
