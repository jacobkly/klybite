// The privacy page, the terms and the contact page. Same voice as copy.ts: plain and short, no em
// dashes, no semicolons. Every claim here is about how the code and the server work today, so
// change the words together with the thing they describe, and move the date.
import { CONTACT_EMAIL, REPO_URL } from "./config";

export type LegalLink = { label: string; href: string };
export type LegalSection = {
  title: string;
  body: readonly string[];
  points?: readonly { name: string; body: string }[];
  links?: readonly LegalLink[];
};
export type LegalDoc = {
  title: string;
  lead: string;
  /** Shown at the top. Also the date it takes effect. */
  updated: string;
  short: readonly string[];
  sections: readonly LegalSection[];
};

const EMAIL: LegalLink = { label: CONTACT_EMAIL, href: `mailto:${CONTACT_EMAIL}` };

export const PRIVACY: LegalDoc = {
  title: "Privacy",
  lead: "Klybite is built to know as little about you as it can. Here's all of it.",
  updated: "2026-12-28",
  short: [
    "No accounts, no ads, no analytics and no tracking cookies.",
    "Your exact location is used on your device and never sent to us.",
    "We don't sell or share anything about you, because we don't have it to sell.",
  ],
  sections: [
    {
      title: "Who runs Klybite",
      body: [
        "Klybite is a free, open source project run by one person in Washington State, USA. It isn't a company and it isn't part of any government. For anything about privacy, send an email.",
      ],
      links: [EMAIL],
    },
    {
      title: "What we collect",
      body: [
        "We don't ask for your name, your email or anything else about you, and there's nothing to sign up for.",
        "The words you search for go to our server so it can answer. We don't keep a log of searches, of pages people open or of who visited. Answers can be kept for a while so the next person gets them faster, with nothing about who asked.",
        "If something breaks, the server can write down the error, and that can include the address of the page that failed. We only use that to fix it. Logs are small and the oldest lines are deleted as new ones come in.",
      ],
    },
    {
      title: "Your location",
      body: [
        "Klybite only asks for your location when you tap a button that uses it. If your phone already allows it, the map uses it again on your next visit. You can turn it off in your browser at any time.",
        "Your exact location stays on your device. It's used there to put you on the map and sort places by distance.",
        "The map does ask for the area you're looking at. When you tap Search this area, we get the middle of the map, rounded to about 100 meters. Our map provider sees which pieces of the map your browser downloads. If the map is centered on you, that's close to where you are, but nothing says it's you.",
      ],
    },
    {
      title: "What's saved on your device",
      body: [
        "Klybite sets no cookies. It saves two things in your browser, and neither is sent to us: your last few searches and the maps app you picked for directions. You can clear both on the About page.",
        "We don't track you here or on other sites, so there's nothing to switch off when your browser sends a Do Not Track or Global Privacy Control signal.",
      ],
      links: [{ label: "Clear them on the About page", href: "/about#section-on-this-device" }],
    },
    {
      title: "Who else is involved",
      body: ["Two services help run the site. Like any service your browser talks to, they can see your IP address."],
      points: [
        {
          name: "Cloudflare",
          body: "All traffic to Klybite goes through Cloudflare, which protects the site and speeds it up. It handles your IP address and the pages you ask for. If it thinks a visitor could be a bot, it may set a security cookie of its own.",
        },
        {
          name: "OpenFreeMap",
          body: "The map's pictures come from OpenFreeMap, with servers in Europe. It gets your IP address, your browser type and which parts of the map you look at. This only happens on pages with a live map.",
        },
      ],
      links: [
        { label: "Cloudflare's privacy policy", href: "https://www.cloudflare.com/privacypolicy/" },
        { label: "OpenFreeMap's privacy policy", href: "https://openfreemap.org/privacy/" },
      ],
    },
    {
      title: "Links to other sites",
      body: [
        "Klybite links to health departments, maps apps and GitHub. Once you're there, their own privacy rules apply.",
      ],
    },
    {
      title: "If you write to us",
      body: [
        "An email reaches an ordinary inbox, forwarded by Cloudflare. We use it to answer you and to fix what you wrote about, and we delete it when you ask. Anything you post on GitHub is public.",
      ],
    },
    {
      title: "Names in inspection records",
      body: [
        "Klybite shows public records about businesses, and some businesses are named after a person. We show the record as the health department published it. We leave out inspectors' free-text notes, since those can name people. If a record about you is wrong, the health department has to correct it at the source. Write to us if we can help with the rest.",
      ],
    },
    {
      title: "Your choices",
      body: [
        "You can ask what we have about you, and ask us to correct it or delete it, wherever you live. Usually that's nothing, unless you've written to us. We'll answer within 30 days.",
        "Where the law asks for a reason to handle this data, ours is keeping the site running and safe, and answering people who write.",
      ],
      links: [EMAIL],
    },
    {
      title: "Children",
      body: [
        "Klybite is for a general audience. It isn't aimed at children under 13, and we don't knowingly collect anything from them.",
      ],
    },
    {
      title: "Changes",
      body: [
        "If this page changes, the date at the top changes too. The site's code is public, so every older version of this page can be read there.",
      ],
      links: [{ label: "See the code on GitHub", href: REPO_URL }],
    },
  ],
};

export const TERMS: LegalDoc = {
  title: "Terms of use",
  lead: "The rules for using Klybite, in plain words. By using the site you agree to them.",
  updated: "2026-12-28",
  short: [
    "Klybite is free, and you don't need an account.",
    "A Klybite rating is our own summary of public records. The health department's record is the official one.",
    "The site comes as it is, with no guarantees. Use your own judgment.",
  ],
  sections: [
    {
      title: "What Klybite is",
      body: [
        "Klybite collects public health inspection records, works out one simple rating from them and shows both. It's a free, open source project run by one person in Washington State, USA. It makes no money and has no ads.",
      ],
    },
    {
      title: "Not an official source",
      body: [
        "Klybite isn't a health department and isn't run, approved or checked by one. The letter is our own, from a public method. It isn't a government grade.",
        "Records can be late, incomplete or wrong, at the source or here. Check the official record before you rely on anything important. Every place links to it.",
        "A good rating doesn't promise that a place is safe, and a bad one doesn't say it will make you sick. Nothing here is medical or legal advice. If you think food made you sick, contact a doctor and your health department.",
      ],
      links: [{ label: "How the rating works", href: "/about" }],
    },
    {
      title: "Using the site",
      body: [
        "Use Klybite for anything legal. Please don't try to break it, get around its limits or send it so many requests that it slows down for others. Don't pass Klybite off as an official source, or suggest that a health department stands behind it or you.",
        "We can block traffic that causes trouble.",
      ],
    },
    {
      title: "Reusing the data",
      body: [
        "You're welcome to reuse what's here. Each part has its own license.",
      ],
      points: [
        {
          name: "Inspection records",
          body: "They belong to the health departments that publish them, and each department's own terms apply. King County's are in the public domain.",
        },
        {
          name: "Klybite ratings",
          body: "The ratings and everything else we work out are free to reuse under CC BY 4.0. Credit Klybite with a link.",
        },
        { name: "The code", body: "Open source under the Apache License 2.0." },
        {
          name: "The map",
          body: "From OpenFreeMap and OpenMapTiles, with data © OpenStreetMap contributors. Their terms apply to it.",
        },
      ],
      links: [
        { label: "CC BY 4.0", href: "https://creativecommons.org/licenses/by/4.0/" },
        { label: "Every source and its terms", href: `${REPO_URL}/blob/main/documentation/data-sources.md` },
      ],
    },
    {
      title: "If you run a place that's listed",
      body: [
        "Places are listed because their inspections are public record. Nobody can pay to be added, removed or rated differently.",
        "If an inspection result is wrong, the health department has to fix it, and Klybite picks up the correction. If Klybite got something else wrong, like the address, the pin or the math, tell us and we'll look into it.",
      ],
      links: [{ label: "Contact us", href: "/contact" }],
    },
    {
      title: "No guarantees",
      body: [
        'Klybite is provided "as is" and "as available". To the maximum extent the law allows, there are no warranties of any kind, express or implied. That includes any warranty that the site or its data is accurate, complete, current or always online, and any implied warranty of merchantability, fitness for a particular purpose or non-infringement.',
        "We can change the site or take it down at any time.",
      ],
    },
    {
      title: "Limits on liability",
      body: [
        "To the maximum extent the law allows, the person who runs Klybite and the people who contribute to it aren't liable for any loss or harm that comes from using the site, not being able to use it or relying on what it shows. That covers direct, indirect, incidental and consequential damages, whatever the legal theory.",
        "Some places don't allow limits like these, so parts of this may not apply to you.",
      ],
    },
    {
      title: "The law that applies",
      body: [
        "These terms follow the laws of Washington State, USA, without its rules on conflicts of law. Any dispute goes to the state or federal courts in Washington, unless the law where you live says otherwise. If a court finds that one part can't be enforced, the rest still counts.",
      ],
    },
    {
      title: "Changes",
      body: [
        "These terms can change. The date at the top says when they last did, and the new ones apply from that day.",
      ],
    },
    { title: "Questions", body: ["Send an email and a person will read it."], links: [EMAIL] },
  ],
};

export const CONTACT = {
  title: "Contact",
  lead: "One person runs Klybite and reads every message. It can take a few days to hear back.",
  county: {
    title: "Ask for your county",
    body: "Tell us which county or city you'd like to see next. If you know where it posts its inspections, add the link. That's the biggest help.",
    link: "Email a county request",
    subject: "County request",
    message: "County or city and state:\n\nWhere it posts inspections, if you know:\n",
  },
  wrong: {
    title: "Something looks wrong",
    body: "For a wrong pin, a wrong name or a page that doesn't work, open the place and use Report a problem, or send an email with a link to the page.",
    official: "Inspection results come from the health department, so only they can change one. If you got sick, tell them too.",
    link: "Email about a problem",
    subject: "Something wrong on Klybite",
  },
  other: {
    title: "Anything else",
    body: "Questions, ideas or press. You can also follow the work or open an issue on GitHub. Issues there are public.",
    github: "Klybite on GitHub",
  },
  privacy: "We only use your email to answer you.",
} as const;

/** An email link with the subject, and some of the message, already filled in. */
export function mailto(subject: string, body?: string): string {
  const parts = [`subject=${encodeURIComponent(subject)}`];
  if (body) parts.push(`body=${encodeURIComponent(body.replace(/\n/g, "\r\n"))}`);
  return `mailto:${CONTACT_EMAIL}?${parts.join("&")}`;
}

export const FOOTER = {
  label: "More about Klybite",
  line: "A free, open project. Not a government website.",
  about: "About",
  contact: "Contact",
  privacy: "Privacy",
  terms: "Terms",
  github: "GitHub",
} as const;
