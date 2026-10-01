import { createFileRoute } from "@tanstack/react-router";

// The game itself is a single self-contained HTML5 file in public/hexcrawler.html.
// This page simply shows it full-screen so the hosted site opens straight into the game.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Realm of the Uncharted — Hex Crawl" },
      { name: "description", content: "A hex-crawl adventure meets Catan-style realm building. Explore, build, trade and outwit rival factions on desktop or mobile." },
      { property: "og:title", content: "Realm of the Uncharted — Hex Crawl" },
      { property: "og:description", content: "Explore a fog-covered hex world, build your realm and deal with rival factions. Plays in any browser." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <iframe
      src="/hexcrawler.html"
      title="Realm of the Uncharted"
      className="fixed inset-0 h-full w-full border-0"
      allow="autoplay; fullscreen"
    />
  );
}
