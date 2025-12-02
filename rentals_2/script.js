// Switch to signup form
document.getElementById('show-signup').addEventListener('click', () => {
    document.getElementById('login-section').style.display = 'none';
    document.getElementById('signup-section').style.display = 'block';
  });
  
  // Switch to login form
  document.getElementById('show-login').addEventListener('click', () => {
    document.getElementById('signup-section').style.display = 'none';
    document.getElementById('login-section').style.display = 'block';
  });
  
  // Handle signup
  document.getElementById('signup-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const username = document.getElementById('signup-username').value.trim();
    const password = document.getElementById('signup-password').value.trim();
  
    if (!username || !password) {
      alert('Please fill in both fields.');
      return;
    }
  
    let users = JSON.parse(localStorage.getItem('users')) || [];
  
    if (users.find(user => user.username === username)) {
      alert('Username already exists!');
      return;
    }
  
    users.push({ username, password });
    localStorage.setItem('users', JSON.stringify(users));
  
    alert('Signup successful! You can now log in.');
    document.getElementById('signup-section').style.display = 'none';
    document.getElementById('login-section').style.display = 'block';
  });
  
  // Handle login
  document.getElementById('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value.trim();
  
    const users = JSON.parse(localStorage.getItem('users')) || [];
    const validUser = users.find(user => user.username === username && user.password === password);
  
    if (validUser) {
      alert('Login successful!');
      document.getElementById('auth-section').style.display = 'none';
      document.getElementById('houses-section').style.display = 'block';
    } else {
      alert('Incorrect username or password.');
    }
  });
  
  // Handle logout
  document.getElementById('logout-btn').addEventListener('click', () => {
    document.getElementById('houses-section').style.display = 'none';
    document.getElementById('auth-section').style.display = 'flex';
    document.getElementById('login-section').style.display = 'block';
  });
  