export function Logo() {
  return (
    <a href="/" className="logo" aria-label="AniMark">
      <svg viewBox="0 0 463 88" aria-hidden="true">
        <use href="/icon.svg#monogram" />
        <g transform="translate(116 14)" fill="#FFFFFF" fillRule="evenodd">
          <path id="logo-a" d="M0 60 18 0H34L52 60H38L35 48H17L14 60ZM20 36H32L26 13Z" />
          <path d="M56 60V0H69L89 35V0H102V60H89L69 25V60Z" />
          <path d="M110 0H124V60H110Z" />
          <path d="M132 60V0H146L160 32 174 0H188V60H175V25L164 50H156L145 25V60Z" />
          <use href="#logo-a" x="192" />
          <path d="M248 60V0H271Q293 0 293 20Q293 33 282 38L295 60H279L268 40H262V60ZM262 28H271Q279 28 279 20T271 12H262Z" />
          <path d="M299 60V0H313V25L330 0H346L325 29 347 60H330L313 35V60Z" />
        </g>
      </svg>
    </a>
  )
}
