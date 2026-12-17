import * as ReactDOM from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.css';
import './styles.scss';
import Main from "./components/Main";
import React from "react";
import createCache from "@emotion/cache";
import {CacheProvider} from "@emotion/react";
import {createTheme, CssBaseline, ThemeProvider} from "@mui/material";
import {Provider as JotaiProvider} from "jotai";
import onDocumentReady from './utils/onDocumentReady';
import {onIpc} from './ipc';

let lastPointerX = 512;
let lastPointerY = 384;
let pressedTarget: Element | undefined;
onIpc('steamvr:input', input => {
  if (input.type === 'scroll') {
    document.elementFromPoint(lastPointerX, lastPointerY)?.dispatchEvent(new WheelEvent('wheel', {
      deltaX: input.x,
      deltaY: input.y,
      bubbles: true,
      cancelable: true,
    }));
    return;
  }

  lastPointerX = input.x;
  lastPointerY = input.y;
  const target = document.elementFromPoint(input.x, input.y);
  if (!target) return;
  const button = input.button === 2 ? 2 : input.button === 4 ? 1 : 0;
  const eventType = input.eventType === 'VREvent_MouseMove'
    ? 'mousemove'
    : input.eventType === 'VREvent_MouseButtonDown' ? 'mousedown' : 'mouseup';
  target.dispatchEvent(new MouseEvent(eventType, {
    view: window,
    bubbles: true,
    cancelable: true,
    clientX: input.x,
    clientY: input.y,
    button,
  }));
  if (eventType === 'mousedown' && button === 0) pressedTarget = target;
  if (eventType === 'mouseup') {
    const shouldClick = pressedTarget === target;
    pressedTarget = undefined;
    if (!shouldClick) return;
    target.dispatchEvent(new MouseEvent('click', {
      view: window,
      bubbles: true,
      cancelable: true,
      clientX: input.x,
      clientY: input.y,
      button,
    }));
  }
});

onDocumentReady(() => {
  const div = document.querySelector<HTMLDivElement>('#maindiv');
  if (!div) throw new Error('Missing renderer mount point');
  const cache = createCache({
    key: 'mui',
    container: document.head ?? document.body,
  });
  const theme = createTheme({
    palette: {
      mode: 'dark',
      primary: {main: '#5fa3ff'},
      success: {main: '#2e7d32'},
    },
  });
  const root = ReactDOM.createRoot(div);
  root.render(React.createElement(
      CacheProvider,
      {value: cache},
      React.createElement(JotaiProvider,
          null,
          React.createElement(
              ThemeProvider,
              {theme},
              React.createElement(CssBaseline),
              React.createElement(Main),
          ),
      ),
  ));
});
