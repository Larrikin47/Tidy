import { Brand } from './Brand';

/**
 * Shown only when the build has no Supabase URL/anon key. Keeps setup mistakes
 * obvious instead of surfacing a blank screen or a confusing auth error.
 */
export function ConfigError() {
  return (
    <div className="config-error">
      <div className="config-error-card">
        <Brand size="lg" />
        <p className="eyebrow">Setup needed</p>
        <h1>Tidy isn’t connected to Supabase yet.</h1>
        <p>
          Add these two variables to <code>.env.local</code> (and to your Vercel
          project for deployments), then reload:
        </p>
        <pre>
          <code>{`VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key`}</code>
        </pre>
        <p className="config-error-note">
          Find both values in Supabase under <strong>Project Settings → API</strong>.
          Use only the anon/publishable key. See the README for the full setup guide.
        </p>
      </div>
    </div>
  );
}
