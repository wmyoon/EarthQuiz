// Top level: one screen per route. Screens share the cached registries and the v3 store.
import { useEffect, useRef } from 'react';
import App from './App';
import { navigate, useRoute } from './app/router';
import { Home } from './screens/Home';

const Root = () => {
  const route = useRoute();
  // Move focus to the new screen's heading on navigation, but not on the first load.
  const firstRender = useRef(true);
  useEffect(() => {
    firstRender.current = false;
  }, []);

  if (route.name === 'classic') {
    return <App key={`classic:${route.scope}`} scope={route.scope} autoStart={route.start} onNavigate={navigate} />;
  }
  if (route.name === 'daily') {
    return (
      <App
        key={`daily:${route.scope}:${route.day}`}
        mode="daily"
        day={route.day}
        scope={route.scope}
        autoStart={route.start}
        onNavigate={navigate}
      />
    );
  }
  if (route.name === 'pinpoint') {
    return (
      <App
        key={`pinpoint:${route.scope}:${route.tier}:${route.region}`}
        mode="pinpoint"
        tier={route.tier}
        region={route.region}
        scope={route.scope}
        autoStart={route.start}
        onNavigate={navigate}
      />
    );
  }
  return <Home key={route.scope} scope={route.scope} onNavigate={navigate} focusOnMount={!firstRender.current} />;
};

export default Root;
