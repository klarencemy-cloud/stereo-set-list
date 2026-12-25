SCREENS.push({group:'Logging in and joining',screens:[
['Log in, sign up','welcome.html',{signup:'Sign up',wrong:'Wrong password','google-failed':'Google login did not work',password:'Sign up: password too short',offline:'Log in without a connection','signup-offline':'Sign up without a connection','too-many':'Too many tries',waiting:'Waiting for the answer',invited:'Sign up after opening an invite',check:'Check your email','sent-again':'Check your email: sent again'}],
['Forgot password','forgot.html',{sent:'The link is on its way',email:'Not an email address',offline:'Without a connection'}],
['New password, from the email','email-link.html',{password:'Password too short',failed:'The link may be used up',offline:'Without a connection',ended:'The link has ended'}],
['Finish signing up, from the email','email-link.html#state=confirm',{'confirm-offline':'Without a connection','confirm-ended':'The link has ended','used-up':'The link was used up on an earlier try','logged-in':'The link has ended, but already logged in'}],
['Pick a display name','name.html',{'no-name':'Google gave no name',offline:'Without a connection'}],
['An invite, opened logged out','join.html',{'no-photo':'A band without a photo','no-inviter':'It is not known who invited, and one member',loading:'Loading',ended:'The invite has ended',failed:'The invite could not be opened'}],
['An invite, opened logged in','join.html#state=logged-in',{'join-failed':'Joining without a connection','ended-logged-in':'The invite has ended',stuck:'In, but this phone could not switch HQ'}],
['Join with a code','join-code.html',{wrong:'Not an invite code','logged-out':'Logged out'}]]});
SCREENS.push({group:'Messages',screens:[
['Just joined: the welcome bar','gigs.html#state=bar-joined'],
['Logged out while a page is open','song.html#state=bar-logged-out'],
['No longer in the HQ, while a page is open','song.html#state=bar-not-member'],
['The HQ was deleted, while a page is open','song.html#state=bar-deleted'],
['A page that crashed','messages.html'],
["Can't reach the site",'cant-reach.html',{trying:'Trying again'}],
['Not found','not-found.html'],
['The old address','moved.html'],
['Privacy','privacy.html',{'logged-in':'Logged in'}]]});
