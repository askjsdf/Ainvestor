const AVANTA_HEADS: Record<string, string> = {
  Felix: '/avatars/avanta/person_01_head.png',
  Nova: '/avatars/avanta/person_02_head.png',
  James: '/avatars/avanta/person_03_head.png',
  Robert: '/avatars/avanta/person_04_head.png',
  Aneka: '/avatars/avanta/person_05_head.png',
  Eliza: '/avatars/avanta/person_06_head.png',
  Christopher: '/avatars/avanta/person_07_head.png',
  George: '/avatars/avanta/person_08_head.png',
  Vortex: '/avatars/avanta/person_01_head.png',
  Brian: '/avatars/avanta/person_03_head.png',
  Sasha: '/avatars/avanta/person_07_head.png',
};

const DEFAULT_USER_AVATAR = '/avatars/avanta/person_01_head.png';

export function agentAvatar(seed: string, bg = 'ecfdf5,f1f5f9'): string {
  const localAvatar = AVANTA_HEADS[seed];
  if (localAvatar) return localAvatar;

  return `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(seed)}&backgroundColor=${bg}`;
}

/** 用户头像：优先用已上传的头像（dataURL / http URL），否则回退默认图 */
export function userAvatar(avatar?: string): string {
  if (avatar && (avatar.startsWith('data:image/') || avatar.startsWith('http'))) return avatar;
  return DEFAULT_USER_AVATAR;
}
