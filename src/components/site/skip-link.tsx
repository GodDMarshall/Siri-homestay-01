/** First stop for keyboard users: jumps past the header to the page content (`<main id="main">`). */
export function SkipLink() {
  return (
    <a className="site-skip" href="#main">
      Skip to content
    </a>
  );
}
