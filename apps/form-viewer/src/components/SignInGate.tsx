import { Card, CardContent, CardHeader, CardDescription } from '@dculus/ui';
import SignInOptions from './SignInOptions';

interface SignInGateProps {
  formTitle: string;
  allowedDomains?: string[] | null;
  onSignedIn: () => void;
}

export default function SignInGate({ formTitle, allowedDomains, onSignedIn }: SignInGateProps) {
  const domainHint = allowedDomains?.length
    ? `Sign in with an email ending in ${allowedDomains.map(d => `@${d}`).join(', ')}.`
    : null;

  return (
    <main className="flex items-center justify-center min-h-screen px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          {/* The page heading: these screens stand alone, so it is the h1 (styled as a card title) */}
          <h1 className="text-xl font-semibold leading-tight tracking-tight">Sign in to continue</h1>
          <CardDescription>
            "{formTitle}" requires sign-in before you can respond.
            {domainHint ? ` ${domainHint}` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SignInOptions allowedDomains={allowedDomains} onSignedIn={onSignedIn} />
        </CardContent>
      </Card>
    </main>
  );
}
