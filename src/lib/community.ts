import { supabase } from './supabase';
import type { SharedBook } from './communityBooks';

export interface Reader { user_id: string; handle: string; share_readlist: boolean; avatar?: string | null }
export interface ReadingList { id: string; user_id: string; name: string; is_public?: boolean; reader_list_books: SharedBook[]; reader_profiles: { handle: string } }
export interface PublicReview extends SharedBook { handle: string; rating: number | null; body: string }
export interface Review extends SharedBook { user_id: string; rating: number | null; body: string; reader_profiles: { handle: string } }
export interface ListPassage { entry_id: string; kind: 'highlight' | 'note'; book_title: string; body: string }
export type ConnectionKind = 'followers' | 'following';
interface ReaderLink { reader: { user_id: string; handle: string } }
interface ProfileNote extends ListPassage { list_id: string; reader_lists: { id: string; name: string; user_id: string } }
export interface Comment { id: string; user_id: string; body: string; handle: string; reply_count: number }
export const PAGE_SIZE = 20;
const range = (page: number): [number, number] => [page * PAGE_SIZE, (page + 1) * PAGE_SIZE];
const bookFields = 'book_key,title,author';
const listFields = 'id,user_id,name,is_public,reader_profiles!inner(handle),reader_list_books(book_key,title,author)';
const reviewFields = 'book_key,title,author,user_id,rating,body,reader_profiles!inner(handle)';

async function result<T>(query: PromiseLike<{ data: T; error: null } | { data: null; error: { code?: string; message: string } }>) {
  const { data, error } = await query;
  if (error) {
    if (error.code === '23505') throw Error('That name is already in use. Choose another.');
    if (['42P01', '42703', 'PGRST202', 'PGRST205'].includes(error.code ?? '')) throw Error('Community is awaiting setup on this Folio server.');
    throw Error('Folio could not reach or update Community. Try again.');
  }
  return data;
}

export const community = {
  profile: (id: string) => result(supabase.from('reader_profiles').select('user_id,handle,share_readlist,avatar').eq('user_id', id).maybeSingle<Reader>()),
  createProfile: (id: string, handle: string) => result(supabase.from('reader_profiles').insert({ user_id: id, handle })),
  editProfile: (owner: string, handle: string, avatar?: string | null) => result(supabase.from('reader_profiles')
    .update({ handle, ...(avatar === undefined ? {} : { avatar }) }).eq('user_id', owner).select('user_id').single()),
  shareReadlist: (id: string, shared: boolean) => result(supabase.from('reader_profiles').update({ share_readlist: shared }).eq('user_id', id).select('user_id').single()),
  connectionCount: async (owner: string, kind: ConnectionKind) => {
    const field = kind === 'followers' ? 'following_id' : 'follower_id';
    const { count, error } = await supabase.from('reader_follows').select('*', { head: true, count: 'exact' }).eq(field, owner);
    if (error || count === null) throw Error('Reader connections are unavailable.');
    return count;
  },
  connections: (owner: string, kind: ConnectionKind, page: number) => {
    const [ownerField, peerField] = kind === 'followers' ? ['following_id','follower_id'] : ['follower_id','following_id'];
    return result(supabase.from('reader_follows').select('reader:reader_profiles!reader_follows_' + peerField + '_fkey(user_id,handle)')
      .eq(ownerField, owner).order(peerField).range(...range(page)).returns<ReaderLink[]>());
  },
  follows: async (me: string, owner: string) => !!await result(supabase.from('reader_follows').select('following_id').eq('follower_id', me).eq('following_id', owner).maybeSingle()),
  follow: (me: string, owner: string) => result(supabase.from('reader_follows').upsert({ follower_id: me, following_id: owner }, { ignoreDuplicates: true })),
  unfollow: (me: string, owner: string) => result(supabase.from('reader_follows').delete().eq('follower_id', me).eq('following_id', owner)),
  liked: async (me: string, key: string) => !!await result(supabase.from('reader_liked_books').select('book_key').eq('user_id', me).eq('book_key', key).maybeSingle()),
  like: (me: string, book: SharedBook) => result(supabase.from('reader_liked_books').upsert({ user_id: me, ...book }, { ignoreDuplicates: true })),
  unlike: (me: string, key: string) => result(supabase.from('reader_liked_books').delete().eq('user_id', me).eq('book_key', key)),
  likedBooks: (owner: string, page: number) => result(supabase.from('reader_liked_books').select(bookFields).eq('user_id', owner)
    .order('created_at', { ascending: false }).order('book_key').range(...range(page)).returns<SharedBook[]>()),
  currentBook: (owner: string) => result(supabase.from('reader_current_books').select(bookFields).eq('user_id', owner).maybeSingle<SharedBook>()),
  shareCurrent: (me: string, book: SharedBook) => result(supabase.from('reader_current_books').upsert({ user_id: me, ...book })),
  clearCurrent: (me: string) => result(supabase.from('reader_current_books').delete().eq('user_id', me)),
  profileNotes: (owner: string, page: number) => result(supabase.from('reader_list_passages')
    .select('list_id,entry_id,kind,book_title,body,reader_lists!inner(id,name,user_id)')
    .eq('reader_lists.user_id', owner).eq('kind', 'note').order('created_at', { ascending: false }).order('list_id').order('entry_id')
    .range(...range(page)).returns<ProfileNote[]>()),
  readers: (prefix: string, page: number) => result(supabase.from('reader_profiles').select('user_id,handle,share_readlist')
    .like('handle', prefix.replace(/_/g, '\\_') + '%').order('handle').range(...range(page)).returns<Reader[]>()),
  lists: (owner: string | null, page: number) => {
    const q = supabase.from('reader_lists').select(listFields)
      .order('created_at', { referencedTable: 'reader_list_books' }).order('book_key', { referencedTable: 'reader_list_books' })
      .limit(3, { referencedTable: 'reader_list_books' });
    return result((owner ? q.eq('user_id', owner) : q.eq('is_public', true)).order('created_at', { ascending: false }).order('id').range(...range(page)).returns<ReadingList[]>());
  },
  list: (id: string) => result(supabase.from('reader_lists').select(listFields).eq('id', id).maybeSingle<ReadingList>()),
  saveList: (id: string, name: string, isPublic: boolean, books: SharedBook[], isNew: boolean) =>
    result(supabase.rpc('save_reader_list', { p_id: id, p_name: name, p_public: isPublic, p_books: books, p_new: isNew })),
  deleteList: (id: string, owner: string) => result(supabase.from('reader_lists').delete().eq('id', id).eq('user_id', owner)),
  listBooks: (id: string, page: number) => result(supabase.from('reader_list_books').select(bookFields).eq('list_id', id)
    .order('created_at').order('book_key').range(...range(page)).returns<SharedBook[]>()),
  addBook: (id: string, book: SharedBook) => result(supabase.from('reader_list_books').upsert({ list_id: id, ...book }, { ignoreDuplicates: true })),
  removeBook: (id: string, key: string) => result(supabase.from('reader_list_books').delete().eq('list_id', id).eq('book_key', key)),
  listPassages: (id: string, page: number) => result(supabase.from('reader_list_passages').select('entry_id,kind,book_title,body')
    .eq('list_id', id).order('created_at').order('entry_id').order('kind').range(...range(page)).returns<ListPassage[]>()),
  publishPassage: (id: string, passage: ListPassage) => result(supabase.from('reader_list_passages')
    .upsert({ list_id: id, ...passage }, { onConflict: 'list_id,entry_id,kind' })),
  removePassage: (id: string, passage: ListPassage) => result(supabase.from('reader_list_passages').delete()
    .eq('list_id', id).eq('entry_id', passage.entry_id).eq('kind', passage.kind)),
  readlist: (owner: string, page: number) => result(supabase.from('reader_readlist').select(bookFields).eq('user_id', owner)
    .order('created_at', { ascending: false }).order('book_key').range(...range(page)).returns<SharedBook[]>()),
  saved: async (owner: string, key: string) => Boolean(await result(supabase.from('reader_readlist').select('book_key').eq('user_id', owner).eq('book_key', key).maybeSingle())),
  save: (owner: string, book: SharedBook) => result(supabase.from('reader_readlist').upsert({ user_id: owner, ...book }, { ignoreDuplicates: true })),
  unsave: (owner: string, key: string) => result(supabase.from('reader_readlist').delete().eq('user_id', owner).eq('book_key', key)),
  reviews: (field: 'user_id' | 'book_key', value: string, page: number) => result(supabase.from('reader_reviews').select(reviewFields).eq(field, value)
    .order('created_at', { ascending: false }).order('user_id').order('book_key').range(...range(page)).returns<Review[]>()),
  recentReviews: (page: number) => result(supabase.from('reader_reviews').select(reviewFields)
    .order('created_at', { ascending: false }).order('user_id').order('book_key').range(...range(page)).returns<Review[]>()),
  publicReviews: (key: string | undefined, page: number) => {
    const query = supabase.from('reader_public_reviews').select('book_key,title,author,handle,rating,body');
    return result((key === undefined ? query : query.eq('book_key', key)).order('created_at', { ascending: false })
      .order('book_key').order('handle').range(...range(page)).returns<PublicReview[]>());
  },
  ratingCount: async (key: string, signedIn: boolean): Promise<number> => {
    // Each book has at most one review per reader. A text-only review has a null rating.
    const { error, count } = await supabase.from(signedIn ? 'reader_reviews' : 'reader_public_reviews')
      .select('rating', { count: 'exact', head: true }).eq('book_key', key).not('rating', 'is', null);
    if (error || count === null) throw Error('Rating count unavailable.');
    return count;
  },
  myReview: (owner: string, key: string) => result(supabase.from('reader_reviews').select(reviewFields).eq('user_id', owner).eq('book_key', key).maybeSingle<Review>()),
  publish: (owner: string, book: SharedBook, rating: number | null, body: string) => result(supabase.from('reader_reviews')
    .upsert({ user_id: owner, ...book, rating, body }, { onConflict: 'user_id,book_key' })),
  deleteReview: (owner: string, key: string) => result(supabase.from('reader_reviews').delete().eq('user_id', owner).eq('book_key', key)),
  comments: (list: string, page: number, parent: string | null = null) => {
    const query = supabase.from('reader_comment_threads').select('id,user_id,body,handle,reply_count').eq('list_id', list);
    return result((parent ? query.eq('parent_id', parent) : query.is('parent_id', null))
      .order('created_at').order('id').range(...range(page)).returns<Comment[]>());
  },
  comment: (id: string, list: string, owner: string, body: string, parent: string | null = null) => result(supabase.from('reader_comments')
    .upsert({ id, list_id: list, user_id: owner, body, parent_id: parent }, { ignoreDuplicates: true })),
  deleteComment: (id: string) => result(supabase.from('reader_comments').delete().eq('id', id)),
};
