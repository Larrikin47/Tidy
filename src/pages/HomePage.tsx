import { Link } from 'react-router-dom';
import { useLists } from '../context/ListsContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { countOpen, formatOpenCount } from '../lib/lists';
import {
  ChevronRightIcon,
  ListIcon,
  SparkleIcon,
} from '../components/Icons';

export function HomePage() {
  useDocumentTitle('Your lists · Tidy');
  const { lists, loading } = useLists();

  const openItems = lists.reduce((sum, list) => sum + countOpen(list.items), 0);
  const doneItems = lists.reduce(
    (sum, list) => sum + list.items.filter((item) => item.done).length,
    0,
  );
  const recentLists = lists.slice(0, 3);

  let heading = 'A clear head starts with a short list.';
  let lead =
    'Create your first list in the sidebar, then add anything you want to get out of your head.';
  if (lists.length > 0 && openItems > 0) {
    heading = 'Pick up where you left off.';
    lead = `You have ${openItems} open ${openItems === 1 ? 'item' : 'items'} across ${lists.length} ${lists.length === 1 ? 'list' : 'lists'}. Choose one on the left to keep going.`;
  } else if (lists.length > 0 && doneItems > 0) {
    heading = 'Everything’s ticked off.';
    lead = `All ${doneItems} ${doneItems === 1 ? 'item is' : 'items are'} done. Add something new whenever you’re ready.`;
  } else if (lists.length > 0) {
    heading = 'Your lists are ready when you are.';
    lead =
      'Open a list on the left to add your first item, or start a new list for whatever is on your mind.';
  }

  return (
    <div className="detail-inner home">
      <section className="home-hero">
        <p className="eyebrow">Overview</p>
        <h1>{heading}</h1>
        <p className="home-lead">{lead}</p>
      </section>

      {loading ? (
        <div className="home-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ) : lists.length === 0 ? (
        <section className="home-steps" aria-labelledby="how-heading">
          <h2 id="how-heading" className="home-section-title">
            How Tidy works
          </h2>
          <ol className="steps-grid">
            <li className="step-card">
              <span className="step-number" aria-hidden="true">
                01
              </span>
              <h3>Make a list</h3>
              <p>Name it after anything — groceries, a trip, a busy week.</p>
            </li>
            <li className="step-card">
              <span className="step-number" aria-hidden="true">
                02
              </span>
              <h3>Add what matters</h3>
              <p>Type it in and press enter. No folders, tags or settings to learn.</p>
            </li>
            <li className="step-card">
              <span className="step-number" aria-hidden="true">
                03
              </span>
              <h3>Tick it off</h3>
              <p>Finished items slide below your open ones, so the next step is on top.</p>
            </li>
          </ol>
        </section>
      ) : (
        <>
          <dl className="stats-grid">
            <div className="stat-card">
              <dt>Lists</dt>
              <dd>{lists.length}</dd>
            </div>
            <div className="stat-card">
              <dt>Open items</dt>
              <dd>{openItems}</dd>
            </div>
            <div className="stat-card stat-card-sage">
              <dt>Ticked off</dt>
              <dd>{doneItems}</dd>
            </div>
          </dl>

          {recentLists.length > 0 ? (
            <section className="home-recent" aria-labelledby="recent-heading">
              <h2 id="recent-heading" className="home-section-title">
                Jump back in
              </h2>
              <ul className="recent-list">
                {recentLists.map((list) => {
                  const open = countOpen(list.items);
                  return (
                    <li key={list.id}>
                      <Link to={`/lists/${list.id}`} className="recent-link">
                        <span className="recent-mark" aria-hidden="true">
                          <ListIcon size={19} />
                        </span>
                        <span className="recent-body">
                          <span className="recent-name">{list.name}</span>
                          <span className="recent-meta">
                            {formatOpenCount(open)} · {list.items.length}{' '}
                            {list.items.length === 1 ? 'item' : 'items'}
                          </span>
                        </span>
                        <ChevronRightIcon size={18} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </>
      )}

      <aside className="tip-card">
        <span className="tip-icon" aria-hidden="true">
          <SparkleIcon size={20} />
        </span>
        <div>
          <p className="tip-title">A small Tidy habit</p>
          <p className="tip-text">
            Tick something off the moment it’s done. Finished items move below
            your open ones, so the next step is always on top.
          </p>
        </div>
      </aside>
    </div>
  );
}
