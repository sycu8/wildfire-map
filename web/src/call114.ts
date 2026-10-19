/** Shared 114 card. The number is the Vietnam fire and rescue switchboard. */
export function callCardHtml(): string {
  return `<div class="call-row">
    <a class="call-card" data-testid="call-114" href="tel:114">
      <span class="call-number">114</span>
      <span class="call-copy">
        <strong data-i18n="call114Title"></strong>
        <span data-i18n="call114Body"></span>
      </span>
    </a>
    <button type="button" class="info" data-info="call114" data-i18n-aria="infoCall114Label" aria-expanded="false" aria-haspopup="dialog" data-testid="info-call114"><span aria-hidden="true">ⓘ</span></button>
  </div>`;
}
