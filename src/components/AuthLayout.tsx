import { Link, Outlet } from 'react-router-dom';
import { Brand } from './Brand';
import { ThemeToggle } from './ThemeToggle';
import { CheckIcon, LockIcon } from './Icons';

const MOCK_OPEN_ITEMS = [
  'Book the car service',
  'Pick up the dry cleaning',
  'Call Mum',
  'Grab flowers for dinner',
];

export function AuthLayout() {
  return (
    <div className="auth-page">
      <aside className="auth-showcase">
        <div className="showcase-glow showcase-glow-one" aria-hidden="true" />
        <div className="showcase-glow showcase-glow-two" aria-hidden="true" />

        <div className="showcase-top">
          <Link to="/" className="brand-link brand-link-on-dark" aria-label="Tidy home">
            <Brand variant="onDark" size="lg" />
          </Link>
          <p className="showcase-mobile-tagline">Small lists. Clear head.</p>
        </div>

        <div className="showcase-main">
          <div className="showcase-copy">
            <p className="eyebrow eyebrow-on-dark">Small lists. Clear head.</p>
            <h2>A clear head starts with a short list.</h2>
            <p>
              Tidy keeps the essentials close and the noise out of the way. Make
              a list, add what matters, and tick it off — nothing more, nothing
              less.
            </p>
          </div>

          <div className="showcase-card-wrap">
            <div className="showcase-card" aria-hidden="true">
              <div className="mock-head">
                <span className="mock-dots">
                  <span />
                  <span />
                  <span />
                </span>
                <span className="mock-label">Weekend</span>
              </div>
              <p className="mock-title">Saturday, sorted.</p>
              <ul className="mock-list">
                {MOCK_OPEN_ITEMS.map((text, index) => {
                  const done = index === 0;
                  return (
                    <li key={text} className={done ? 'mock-row is-done' : 'mock-row'}>
                      <span className={done ? 'mock-check is-checked' : 'mock-check'}>
                        {done ? <CheckIcon size={13} /> : null}
                      </span>
                      <span className="mock-text">{text}</span>
                    </li>
                  );
                })}
              </ul>
              <div className="mock-foot">
                <span className="mock-pill">3 open</span>
                <span className="mock-pill mock-pill-quiet">1 done</span>
              </div>
            </div>
            <div className="showcase-sticker" aria-hidden="true">
              One thing
              <br />
              at a time.
            </div>
          </div>
        </div>

        <div className="showcase-bottom">
          <p>
            <LockIcon size={16} />
            Private by default. Share only when you choose.
          </p>
        </div>
      </aside>

      <main className="auth-panel">
        <ThemeToggle className="auth-theme-toggle" />
        <div className="auth-card">
          <Outlet />
        </div>
        <p className="auth-panel-foot">Tidy · Small lists, clear head.</p>
      </main>
    </div>
  );
}
