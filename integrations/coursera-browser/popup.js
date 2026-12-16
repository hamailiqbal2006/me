const toggle = document.getElementById('enabled');
chrome.storage.local.get('enabled').then(settings=>{toggle.checked=settings.enabled===true;});
toggle.addEventListener('change',()=>{void chrome.storage.local.set({enabled:toggle.checked});});
