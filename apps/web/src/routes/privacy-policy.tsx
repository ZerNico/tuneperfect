import { createFileRoute } from "@tanstack/solid-router";

import Glow from "~/components/glow";
import Tag from "~/components/ui/tag";

export const Route = createFileRoute("/privacy-policy")({
  component: PrivacyPolicyComponent,
});

function PrivacyPolicyComponent() {
  const context = Route.useRouteContext();
  const config = context().config;

  const githubUrl = () => (config.GITHUB_REPO ? `https://github.com/${config.GITHUB_REPO}` : "");
  const supportEmail = () => config.SUPPORT_EMAIL || "";

  return (
    <div class="relative mx-auto max-w-3xl px-5 pt-32 pb-24">
      <Glow mode="title" class="-inset-x-[30%] top-0 h-[40rem]" strength={0.7} />
      <div class="mb-14 flex flex-col items-start gap-4">
        <Tag>Legal</Tag>
        <h1 class="text-4xl font-bold md:text-6xl">Privacy Policy</h1>
        <p class="text-white/50">Last updated: December 26th, 2026</p>
      </div>

      <div class="space-y-12 leading-relaxed text-white/75">
        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">1. Data Controller and Contact Information</h2>
          <div class="space-y-4">
            <div>
              <h3 class="mb-2 text-lg font-bold text-white">Responsible Party (Controller)</h3>
              <p>
                The data controller for this website is the operator of Tune Perfect, a non-commercial open-source
                project. You can contact us at{" "}
                <a href={`mailto:${supportEmail()}`} class="font-bold text-sky-400 underline-offset-4 hover:underline">
                  {supportEmail()}
                </a>{" "}
                or through our{" "}
                <a
                  href={githubUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="font-bold text-sky-400 underline-offset-4 hover:underline"
                >
                  GitHub repository
                </a>
                .
              </p>
            </div>
            <div>
              <h3 class="mb-2 text-lg font-bold text-white">Data Protection Officer</h3>
              <p>
                If you have questions about data protection, you can contact us at{" "}
                <a href={`mailto:${supportEmail()}`} class="font-bold text-sky-400 underline-offset-4 hover:underline">
                  {supportEmail()}
                </a>
                .
              </p>
            </div>
          </div>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">2. General Information About Data Processing</h2>
          <div class="space-y-4">
            <div>
              <h3 class="mb-2 text-lg font-bold text-white">Scope of Personal Data Processing</h3>
              <p>
                We process personal data of our users only to the extent necessary to provide a functional website and
                our gaming services. Tune Perfect is a non-commercial, open-source project that does not generate
                revenue. The processing of personal data takes place regularly only with the consent of the user. An
                exception applies in cases where prior consent cannot be obtained for factual reasons and the processing
                of the data is permitted by law.
              </p>
            </div>
            <div>
              <h3 class="mb-2 text-lg font-bold text-white">Legal Basis for Data Processing</h3>
              <p>
                Insofar as we obtain consent from the data subject for personal data processing operations, Art. 6 para.
                1 lit. a EU General Data Protection Regulation (GDPR) serves as the legal basis.
              </p>
              <p class="mt-2">
                When processing personal data that is necessary for the performance of providing our free gaming
                service, Art. 6 para. 1 lit. b GDPR serves as the legal basis.
              </p>
              <p class="mt-2">
                When processing personal data that is necessary for compliance with a legal obligation, Art. 6 para. 1
                lit. c GDPR serves as the legal basis.
              </p>
              <p class="mt-2">
                When processing personal data that is necessary to protect the vital interests of the data subject or
                another natural person, Art. 6 para. 1 lit. d GDPR serves as the legal basis.
              </p>
              <p class="mt-2">
                If processing is necessary to safeguard a legitimate interest (such as maintaining the security and
                functionality of our free service) and if the interests, fundamental rights and freedoms of the data
                subject do not outweigh this interest, Art. 6 para. 1 lit. f GDPR serves as the legal basis for
                processing.
              </p>
            </div>
          </div>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">3. Server Log Files</h2>
          <p>
            The website provider automatically collects and stores information in so-called server log files, which your
            browser automatically transmits to us. These are:
          </p>
          <ul class="mt-2 list-disc space-y-2 pl-6 marker:text-white/40">
            <li>Browser type and browser version</li>
            <li>Operating system used</li>
            <li>Referrer URL</li>
            <li>Host name of the accessing computer</li>
            <li>Time of the server request</li>
            <li>IP address</li>
          </ul>
          <p class="mt-4">
            This data is not merged with other data sources. The basis for data processing is Art. 6 para. 1 lit. f
            GDPR, which allows the processing of data to fulfill a contract or for measures preliminary to a contract.
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">4. Analytics with PostHog (Cookieless)</h2>
          <p>
            We use PostHog, an open-source product analytics platform, in fully cookieless mode on our website, in the
            companion app, and in versions of the desktop game before 0.8.0. Newer versions of the game don't use it.
            PostHog Cloud EU (Frankfurt) is the data processor. We use this data to understand aggregate usage patterns
            and improve our services.
          </p>
          <div class="mt-4 space-y-2">
            <p>
              <strong>What data do we collect?</strong>
            </p>
            <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
              <li>
                <strong>Pageviews and page transitions:</strong> we count which pages are visited and how visitors move
                between them.
              </li>
              <li>
                <strong>Aggregate event counts:</strong> we count occurrences of specific actions (such as starting a
                download) without linking them to an individual.
              </li>
              <li>
                <strong>Unhandled client-side errors:</strong> when the website or app crashes, the error message and
                stack trace are captured so we can fix bugs.
              </li>
              <li>
                <strong>No cookies, no localStorage, no device fingerprinting.</strong> We do not call PostHog's
                identify() function, so analytics events are not linked to your user account. Autocapture and session
                recording are disabled.
              </li>
              <li>
                <strong>Server-side hash for unique counts:</strong> PostHog computes a privacy-preserving hash on its
                servers from your IP address, user agent, and the hostname. The salt rotates daily and is deleted at day
                end. The hash cannot be reversed to identify you. Your IP address itself is stripped before storage.
              </li>
            </ul>
          </div>
          <p class="mt-4">
            <strong>Why do we collect this data?</strong>
          </p>
          <ul class="mt-2 list-disc space-y-2 pl-6 marker:text-white/40">
            <li>To analyze aggregate website traffic to improve our content and offerings.</li>
            <li>To understand which platforms (e.g., Windows, macOS, Linux) are most popular for downloads.</li>
            <li>To monitor the performance and stability of our website and apps.</li>
            <li>
              To diagnose and fix bugs that occur in the website, companion app, or older versions of the desktop game.
            </li>
          </ul>
          <p class="mt-4">
            <strong>Legal basis:</strong> We don't store anything on your device for this. For the processing of the
            resulting anonymous aggregate data, we rely on our legitimate interest (Art. 6 para. 1 lit. f GDPR) in
            understanding usage and improving our free open-source service. For more information, please refer to{" "}
            <a
              href="https://posthog.com/privacy"
              target="_blank"
              rel="noopener noreferrer"
              class="font-bold text-sky-400 underline-offset-4 hover:underline"
            >
              the PostHog privacy policy
            </a>
            .
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">4b. Error Reports and Usage Data from the Desktop Game</h2>
          <p>
            From version 0.8.0 on, the game asks you once whether it may share error reports and usage data. It sends
            nothing before you answer, and nothing if you decline. You can change your answer at any time in the
            settings under General. The data goes to our own server and is not passed on to anyone.
          </p>
          <div class="mt-4 space-y-2">
            <p>
              <strong>What does an error report contain?</strong>
            </p>
            <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
              <li>The kind of error and the place in our source code where it happened.</li>
              <li>The version of the game, your operating system, and the type of processor.</li>
              <li>
                No account, no name, no song, no file or folder names, no microphone names, no scores, and no ID that
                would connect several reports.
              </li>
            </ul>
          </div>
          <div class="mt-4 space-y-2">
            <p>
              <strong>What usage data is there?</strong>
            </p>
            <p>
              Only counts of how often something happened, together with the version of the game. For example how often
              the game was started and on which operating system, whether songs, microphones, phones and updates worked,
              and which features and settings are used, like the difficulty, the number of singers or the rough size of
              the song library. We add these numbers up per day for all players, each on its own. They contain no
              account, no name, no song and no ID.
            </p>
          </div>
          <p class="mt-4">
            When the game shows an error screen, you can also send that one report yourself with "Send report". It
            contains the error message as well. The screen shows you exactly what will be sent.
          </p>
          <p class="mt-4">
            <strong>Storage:</strong> We only count how often an error happens per day. Errors that didn't happen for 90
            days are deleted. The added up usage numbers are kept. Your IP address is not stored with either. To prevent
            abuse, we count how many requests come from an IP address and keep that number for up to one day.
          </p>
          <p class="mt-4">
            <strong>Legal basis:</strong> Your consent (Art. 6 para. 1 lit. a GDPR and Section 25(1) TDDDG), which you
            can withdraw at any time in the settings. For limiting the number of requests, our legitimate interest in
            the security of our service (Art. 6 para. 1 lit. f GDPR).
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">4c. Errors on Our Server</h2>
          <p>
            When something goes wrong on our API server, we count it so we can find and fix the bug. This happens on our
            own server.
          </p>
          <div class="mt-4 space-y-2">
            <p>
              <strong>What data do we collect?</strong>
            </p>
            <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
              <li>The kind of error, the place in our source code, the function that was called, and the day.</li>
              <li>Neither your account ID nor your IP address is stored with it.</li>
              <li>Errors that didn't happen for 90 days are deleted.</li>
            </ul>
          </div>
          <p class="mt-4">
            <strong>Legal basis:</strong> Art. 6 para. 1 lit. f GDPR (legitimate interest in service reliability and
            security). You may object to this processing at any time per Art. 21 GDPR by contacting{" "}
            <a href={`mailto:${supportEmail()}`} class="font-bold text-sky-400 underline-offset-4 hover:underline">
              {supportEmail()}
            </a>
            .
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">5. Information We Collect</h2>
          <div class="space-y-4">
            <div>
              <h3 class="mb-2 text-lg font-bold text-white">Account Information</h3>
              <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
                <li>Email address (required for account creation and verification)</li>
                <li>Username (optional, for your profile display)</li>
                <li>Password (securely hashed and stored)</li>
                <li>Profile image (optional)</li>
              </ul>
              <p class="mt-2 text-sm text-white/55">
                Legal basis: Art. 6 para. 1 lit. b GDPR (performance of contract)
              </p>
            </div>
            <div>
              <h3 class="mb-2 text-lg font-bold text-white">OAuth Information</h3>
              <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
                <li>When you sign in with Discord or Google, we store your account ID from those services</li>
                <li>We do not store your passwords from third-party services</li>
              </ul>
              <p class="mt-2 text-sm text-white/55">
                Legal basis: Art. 6 para. 1 lit. b GDPR (performance of contract)
              </p>
            </div>
            <div>
              <h3 class="mb-2 text-lg font-bold text-white">Game Data</h3>
              <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
                <li>Your game scores and high scores</li>
                <li>Lobby participation data</li>
                <li>Game session information</li>
              </ul>
              <p class="mt-2 text-sm text-white/55">
                Legal basis: Art. 6 para. 1 lit. b GDPR (performance of contract)
              </p>
            </div>
            <div>
              <h3 class="mb-2 text-lg font-bold text-white">Technical Information</h3>
              <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
                <li>User agent information (for security purposes)</li>
                <li>Session tokens (for keeping you logged in)</li>
                <li>Account creation and update timestamps</li>
                <li>IP addresses (for security and fraud prevention)</li>
              </ul>
              <p class="mt-2 text-sm text-white/55">
                Legal basis: Art. 6 para. 1 lit. f GDPR (legitimate interests in security and fraud prevention)
              </p>
            </div>
          </div>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">6. How We Use Your Information</h2>
          <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
            <li>To create and manage your account</li>
            <li>To provide the karaoke gaming experience</li>
            <li>To save your game progress and high scores</li>
            <li>To enable multiplayer lobby functionality</li>
            <li>To send account verification emails</li>
            <li>To maintain the security of your account and prevent fraud</li>
            <li>To comply with legal obligations</li>
            <li>To improve our services based on usage patterns</li>
          </ul>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">7. Data Storage and Security</h2>
          <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
            <li>Your data is stored securely in our database with appropriate technical and organizational measures</li>
            <li>Passwords are hashed using industry-standard encryption (argon2id)</li>
            <li>We use secure tokens for authentication</li>
            <li>Email verification is required for account activation</li>
            <li>Access to personal data is restricted to authorized personnel only</li>
            <li>We regularly review and update our security measures</li>
          </ul>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">8. Data Sharing and Third Parties</h2>
          <p class="mb-2">We do not sell, trade, or share your personal information with third parties, except:</p>
          <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
            <li>When required by law or legal process</li>
            <li>To protect our rights, property, and safety, or that of our users</li>
            <li>With your explicit consent</li>
            <li>
              With service providers who assist us in operating our website (under strict data processing agreements)
            </li>
          </ul>
          <p class="mt-4">
            Any third-party service providers are carefully selected and contractually bound to process data only
            according to our instructions and in compliance with GDPR. As a non-commercial project, we have no financial
            incentive to share your data.
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">9. International Data Transfers</h2>
          <p>
            If we transfer personal data to countries outside the European Economic Area (EEA), we ensure appropriate
            safeguards are in place, such as:
          </p>
          <ul class="mt-2 list-disc space-y-2 pl-6 marker:text-white/40">
            <li>Adequacy decisions by the European Commission</li>
            <li>Standard contractual clauses approved by the European Commission</li>
            <li>Binding corporate rules</li>
            <li>Certification schemes</li>
          </ul>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">10. Your Rights Under GDPR</h2>
          <p class="mb-2">Under the General Data Protection Regulation, you have the following rights:</p>
          <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
            <li>
              <strong>Right of access (Art. 15 GDPR):</strong> You can request information about your personal data we
              process
            </li>
            <li>
              <strong>Right to rectification (Art. 16 GDPR):</strong> You can request correction of inaccurate personal
              data
            </li>
            <li>
              <strong>Right to erasure (Art. 17 GDPR):</strong> You can request deletion of your personal data
            </li>
            <li>
              <strong>Right to restriction of processing (Art. 18 GDPR):</strong> You can request limitation of
              processing
            </li>
            <li>
              <strong>Right to data portability (Art. 20 GDPR):</strong> You can request your data in a portable format
            </li>
            <li>
              <strong>Right to object (Art. 21 GDPR):</strong> You can object to processing based on legitimate
              interests
            </li>
            <li>
              <strong>Right to withdraw consent:</strong> Where processing is based on consent, you can withdraw it at
              any time
            </li>
          </ul>
          <p class="mt-4">
            To exercise these rights, please contact us at{" "}
            <a href={`mailto:${supportEmail()}`} class="font-bold text-sky-400 underline-offset-4 hover:underline">
              {supportEmail()}
            </a>
            .
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">11. Data Retention</h2>
          <p class="mb-2">
            We retain your data for as long as your account is active or as needed to provide you services. When you
            delete your account:
          </p>
          <ul class="list-disc space-y-2 pl-6 marker:text-white/40">
            <li>
              Most of your personal data will be deleted. Some information, like high scores associated with your
              profile, may be retained anonymously.
            </li>
            <li>
              We may retain some data for legitimate interests, such as fraud prevention or to comply with legal
              obligations.
            </li>
          </ul>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">12. Cookies</h2>
          <p>
            We use essential session cookies to maintain your login status and ensure the basic functionality of our
            service. We do not use any cookies, localStorage, or similar storage for analytics, tracking, or advertising
            purposes (see Section 4 above).
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">13. Links to Other Websites</h2>
          <p>
            Our website may contain links to other websites that are not operated by us. If you click on a third-party
            link, you will be directed to that third party's site. We strongly advise you to review the Privacy Policy
            of every site you visit.
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">14. Children's Privacy</h2>
          <p>
            Our service does not address anyone under the age of 13. We do not knowingly collect personal identifiable
            information from children under 13. If you are a parent or guardian and you are aware that your child has
            provided us with personal information, please contact us.
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">15. Changes to This Privacy Policy</h2>
          <p>
            We may update our Privacy Policy from time to time. We will notify you of any changes by posting the new
            Privacy Policy on this page. You are advised to review this Privacy Policy periodically for any changes.
          </p>
        </section>

        <section>
          <h2 class="mb-4 text-2xl font-bold text-white">16. Contact Us</h2>
          <p>
            If you have any questions about this Privacy Policy, you can contact us at{" "}
            <a href={`mailto:${supportEmail()}`} class="font-bold text-sky-400 underline-offset-4 hover:underline">
              {supportEmail()}
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
