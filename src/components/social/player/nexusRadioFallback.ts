import type { NexusRadioTrack } from './nexusRadioTypes';

/**
 * Offline Dev Preview Catalog for Nexus Radio.
 *
 * Clearly marked as local dev preview data (`isDevPreview: true`) so you can test
 * mode switching, artwork fallbacks, native audio scrub/transport, queue scrolling,
 * and heart/play metrics with zero Supabase egress during the blackout.
 *
 * Once Supabase audio-vault streaming is online, replace or hydrate this list from
 * verified band/label release uploads (`audio_vault_tracks`).
 */
export const NEXUS_RADIO_DEV_PREVIEW_CATALOG: NexusRadioTrack[] = [
  {
    id: 'nr-ve-symbiotic-voracity',
    title: 'Symbiotic Voracity',
    bandId: 'cbddb810-259b-4230-9968-3d402dfdb872',
    bandName: 'Virulent Excision',
    releaseTitle: 'Heinous Interstellar Malformations',
    releaseId: '26cd1996-9343-4c49-8a49-5adfff92acb9',
    genreKey: 'Brutal Death Metal',
    artworkUrl: '',
    audioUrl: '',
    durationSec: 244,
    verified: true,
    releaseYear: '2020',
    labelName: 'Brutal Mind',
    isDevPreview: true,
  },
  {
    id: 'nr-ve-xenomorphic-trepidation',
    title: 'Xenomorphic Trepidation',
    bandId: 'cbddb810-259b-4230-9968-3d402dfdb872',
    bandName: 'Virulent Excision',
    releaseTitle: 'Heinous Interstellar Malformations',
    releaseId: '26cd1996-9343-4c49-8a49-5adfff92acb9',
    genreKey: 'Slamming BDM',
    artworkUrl: '',
    audioUrl: '',
    durationSec: 219,
    verified: true,
    releaseYear: '2020',
    labelName: 'Brutal Mind',
    isDevPreview: true,
  },
  {
    id: 'nr-stabbing-extirpated-mortal-process',
    title: 'Extirpated Mortal Process',
    bandId: '436d87a1-cbe5-4f29-936d-87a1cbe50f29',
    bandName: 'Stabbing',
    releaseTitle: 'Extirpated Mortal Process',
    releaseId: 'preview-rel-stabbing-emp',
    genreKey: 'Brutal Death Metal',
    artworkUrl: '',
    audioUrl: '',
    durationSec: 196,
    verified: true,
    releaseYear: '2022',
    labelName: 'Comatose Music',
    isDevPreview: true,
  },
  {
    id: 'nr-cordyceps-betrayal',
    title: 'Betrayal',
    bandId: 'b555d398-2838-4a49-878f-f7cd12d972ef',
    bandName: 'Cordyceps',
    releaseTitle: 'Betrayal',
    releaseId: 'preview-rel-cordyceps-betrayal',
    genreKey: 'Technical Slam',
    artworkUrl: '',
    audioUrl: '',
    durationSec: 214,
    verified: true,
    releaseYear: '2020',
    labelName: 'Unique Leader Records',
    isDevPreview: true,
  },
  {
    id: 'nr-defeated-sanity-phytodigestion',
    title: 'Phytodigestion',
    bandId: '02015dd8-0c88-4fc6-b0ea-542967e0a033',
    bandName: 'Defeated Sanity',
    releaseTitle: 'Chronicles of Lunacy',
    releaseId: 'preview-rel-defeated-sanity-col',
    genreKey: 'Technical BDM',
    artworkUrl: '',
    audioUrl: '',
    durationSec: 238,
    verified: true,
    releaseYear: '2024',
    labelName: 'Season of Mist',
    isDevPreview: true,
  },
  {
    id: 'nr-aeon-aeons-black',
    title: 'Aeons Black',
    bandId: '0f365267-3742-4ddb-a853-ad458a233c62',
    bandName: 'Aeon',
    releaseTitle: 'Aeons Black',
    releaseId: 'preview-rel-aeon-black',
    genreKey: 'Death Metal',
    artworkUrl: '',
    audioUrl: '',
    durationSec: 229,
    verified: true,
    releaseYear: '2012',
    labelName: 'Metal Blade Records',
    isDevPreview: true,
  },
  {
    id: 'nr-extermination-dismemberment-omnivore',
    title: 'Omnivore',
    bandId: '2e4753ed-3af6-454d-912a-0512c544fb12',
    bandName: 'Extermination Dismemberment',
    releaseTitle: 'Dehumanization Protocol',
    releaseId: 'preview-rel-ed-dehumanization',
    genreKey: 'Slamming BDM',
    artworkUrl: '',
    audioUrl: '',
    durationSec: 251,
    verified: true,
    releaseYear: '2023',
    labelName: 'Unique Leader Records',
    isDevPreview: true,
  },
  {
    id: 'nr-peelingflesh-shoot-2-kill',
    title: 'Shoot 2 Kill',
    bandId: '2f0193f8-295c-4b0a-905f-c01b18ea18a9',
    bandName: 'Peelingflesh',
    releaseTitle: 'The G Code',
    releaseId: 'preview-rel-peelingflesh-gcode',
    genreKey: 'Slam Death Metal',
    artworkUrl: '',
    audioUrl: '',
    durationSec: 178,
    verified: true,
    releaseYear: '2024',
    labelName: 'Unique Leader Records',
    isDevPreview: true,
  },
];

export function countVerifiedBandsInCatalog(tracks: readonly NexusRadioTrack[]): number {
  const uniqueBandIds = new Set<string>();
  for (const track of tracks) {
    if (track?.verified && track.bandId) {
      uniqueBandIds.add(track.bandId);
    }
  }
  return uniqueBandIds.size;
}
