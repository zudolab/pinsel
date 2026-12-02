import type { Child } from "@takazudo/zfb/zudo-react";
import { ArtWindow } from "../art-window/art-window";
import { Breadcrumb } from "../breadcrumb/breadcrumb";

export interface ArticleHeadingProps {
  title: string;
  description: string;
  eyebrow: string;
  /** The slug identifies titles with an approved phrase layout. */
  slug: string;
  parentLabel: string;
  parentHref: string;
}

// The approved free-tuition heading keeps each phrase unbroken.
export const TITLE_PHRASES: Readonly<Record<string, readonly string[]>> = {
  "free-tuition": ["ドイツの美大は", "学費が無料"],
};

export function articleHeadingTitle(slug: string, title: string): Child {
  const phrases = TITLE_PHRASES[slug];
  if (!Array.isArray(phrases) || phrases.join("") !== title) return title;
  return phrases.map((phrase) => <span class="title-phrase">{phrase}</span>);
}

/** A note article's breadcrumb, heading block and ribbon art (`build.py note()`). */
export function ArticleHeading(props: ArticleHeadingProps): Child {
  return (
    <>
      <Breadcrumb label={props.title} parentLabel={props.parentLabel} parentHref={props.parentHref} />
      <div class="container article-heading">
        <header class="page-heading reading-zone">
          <div>
            <p class="eyebrow">{props.eyebrow}</p>
            <h1>{articleHeadingTitle(props.slug, props.title)}</h1>
          </div>
          <div class="page-heading__description">
            <p>{props.description}</p>
          </div>
        </header>
      </div>
      <ArtWindow slot="hero" size="ribbon" />
    </>
  );
}
