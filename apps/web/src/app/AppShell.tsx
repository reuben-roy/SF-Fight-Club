import { Suspense, useEffect, useRef, useState, type ReactElement } from "react";
import { Link, NavLink, Outlet, createBrowserRouter, useLocation } from "react-router-dom";

import { Icon } from "../art/icons.js";
import { PlaceholderPage, StripeWipe, classNames } from "../styles/components.js";
import { useAppState } from "../styles/app-state.js";
import { AppStoreProvider, useAppStore } from "../data/index.js";
import { ROUTES } from "../routes.js";

function formatWallet(wallet: number): string {
  return wallet.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function TopBar(): ReactElement {
  const { muted, setMuted, reducedMotion, setReducedMotion, sound } = useAppState();
  const { state } = useAppStore();

  const toggleSound = (): void => {
    const next = !muted;
    setMuted(next);
    if (!next) sound.play("select");
  };

  return (
    <header className="sfc-topbar">
      <Link to="/" className="sfc-brand">
        <span className="sfc-brand__mark" aria-hidden="true" />
        SF FIGHT CLUB
      </Link>
      <nav className="sfc-topbar__nav" aria-label="Main">
        <NavLink to="/studio" className="sfc-navlink">Fight Night</NavLink>
        <NavLink to="/tower" className="sfc-navlink">
          Tower
        </NavLink>
      </nav>
      <div className="sfc-topbar__spacer" />
      <span className="sfc-wallet" aria-label={`Wallet balance: ${state.wallet} play dollars`}>
        <Icon name="coin" size={14} />
        <span aria-hidden="true">S$ {formatWallet(state.wallet)}</span>
      </span>
      <div className="sfc-topbar__toggles">
        <button
          type="button"
          className={classNames("sfc-btn", "sfc-btn--sm")}
          aria-pressed={!muted}
          onClick={toggleSound}
        >
          {muted ? "Sound off" : "Sound on"}
        </button>
        <button
          type="button"
          className={classNames("sfc-btn", "sfc-btn--sm")}
          aria-pressed={reducedMotion}
          onClick={() => setReducedMotion(!reducedMotion)}
        >
          Reduced motion {reducedMotion ? "on" : "off"}
        </button>
      </div>
    </header>
  );
}

function Shell(): ReactElement {
  const location = useLocation();
  const [wipe, setWipe] = useState(false);
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setWipe(true);
    const id = window.setTimeout(() => setWipe(false), 980);
    return () => window.clearTimeout(id);
  }, [location.pathname]);

  return (
    <AppStoreProvider>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link
        href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Pixelify+Sans:wght@500;600;700&family=Space+Mono:wght@400;700&display=swap"
        rel="stylesheet"
      />
      <div className="sfc-shell" data-broadcast-shell>
        <TopBar />
        <main id="main">
          <Suspense fallback={<PlaceholderPage kicker="Loading" title="SF FIGHT CLUB" />}>
            <Outlet />
          </Suspense>
        </main>
        <footer className="sfc-footer">
          SF Fight Club / Play money only, no cash value
        </footer>
        <StripeWipe active={wipe} />
      </div>
    </AppStoreProvider>
  );
}

function NotFound(): ReactElement {
  return <PlaceholderPage kicker="404" title="NO SUCH FLOOR" body="That route is not on the card. Go back to the Tower." />;
}

const router = createBrowserRouter([
  { path: "/studio", lazy: async () => ({ Component: (await import("../studio/index.js")).default }) },
  { path: "/studio/screen", lazy: async () => ({ Component: (await import("../studio/Screen.js")).default }) },
  { path: "/show", lazy: async () => ({ Component: (await import("../show/index.js")).default }) },
  {
    element: <Shell />,
    children: [
      ...ROUTES.map((route) => ({
        path: route.path,
        element: <route.Component />,
      })),
      { path: "*", element: <NotFound /> },
    ],
  },
]);

export { router };
