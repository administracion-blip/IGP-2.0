import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';
import { focus, fontFamily } from './constants/theme';

/**
 * Asegura altura completa en web (html/body/#root). Sin esto la app puede verse en blanco.
 * @see https://necolas.github.io/react-native-web/docs/setup/#root-element
 */
export default function RootHtml({ children }: PropsWithChildren) {
  return (
    <html lang="es">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <title>IGP</title>
        <meta name="theme-color" content="#0ea5e9" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="IGP" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <ScrollViewStyleReset />
        <style
          dangerouslySetInnerHTML={{
            __html: `
              body { font-family: '${fontFamily.regular}', sans-serif; }
              :focus-visible {
                outline: ${focus.width}px solid ${focus.color};
                outline-offset: ${focus.offset}px;
              }
            `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
