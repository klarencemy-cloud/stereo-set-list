/* The nine answers of 25 December 2026 that show on a screen, in the order of the questions. tip: what to try; side: a phone on its side */
SCREENS.push({group:'Your answers, 1 to 9',screens:[
['1. Stage tools stay while you use them','stage.html#state=tools',{},{tip:"The buttons stay while Stage tools is open. Press Stage tools to close it: after 3 seconds everything hides. On desktop they also stay while the mouse is on a button."}],
['2. One tap stops the metronome','song.html#state=playing-tools',{},{tip:"The metronome plays with its panel closed. Its button is black and says Stop: one tap and it stops. The next song starts silent."}],
['3. Too many songs for the setlist','import-playlist.html#state=truncated',{},{tip:"The message says how many songs still fit. Untick songs and it counts down; Add works again once they fit. Nothing is added before that."}],
['4. Leaving with songs chosen','import-playlist.html#state=leave',{},{tip:"Shows when you changed the ticks or pasted a list, and then press Cancel, Back or the menu."}],
['5. Enter loads the playlist','gigs.html#state=new-link',{},{tip:"Click in the Spotify playlist box and press Enter: the songs load. Before, Enter tried to create the gig."}],
["6. The playlist's picture becomes the photo",'gigs.html#state=new-playlist',{},{tip:"One line under the playlist's name says it. It isn't there when you added your own photo."}],
['7. A playlist looks the same in both places','import-playlist.html#state=loaded',{},{tip:"This is Import Playlist in a gig. The link box, the songs and the ticks look the same as in number 6, New gig."}],
['8. Now playing on one line while you edit','setlist.html#state=recording-on',{},{tip:"Phone only: Pause, the song, the time and the X, on top of Save. Desktop keeps the whole card."}],
['9. Phone on its side: no menu while you edit','setlist.html',{},{side:true,tip:"The menu at the bottom is gone while Cancel and Save are there, so there is more room for the setlist. It is back when you hold the phone upright."}]]});
