// Hide fallback message if JS loads
try {
    document.getElementById('fallback').style.display = 'none';
} catch (e) {
    console.error('Error hiding fallback:', e);
}

// Sample data for houses with new areas and images
const houses = [
    { id: 1, location: "Kimumu", price: 200, booked: false, images: ["images/kitchen1.jpg", "images/bedroom1.jpg"] },
    { id: 2, location: "Sogomo", price: 150, booked: false, images: ["images/bathroom.jpg"] },
    { id: 3, location: "Marura", price: 180, booked: true, images: ["images/kitchen2.jpg"] },
    { id: 4, location: "Hawaii", price: 220, booked: false, images: ["images/kitchen3.jpg", "images/bedroom1.jpg"] },
    { id: 5, location: "Jerusalem", price: 190, booked: false, images: ["images/kitchen4.jpg"] },
    { id: 6, location: "Mti Moja", price: 160, booked: true, images: ["images/kitchen1.jpg"] },
    { id: 7, location: "Junction", price: 170, booked: false, images: ["images/kitchen2.jpg", "images/bathroom.jpg"] }
];

// Load users from localStorage or initialize empty array
let users = [];
try {
    users = JSON.parse(localStorage.getItem('users')) || [];
    console.log('Loaded users:', users);
} catch (e) {
    console.error('Error loading users from localStorage:', e);
    users = [];
}

// Toggle between login and signup
try {
    document.getElementById('show-login').addEventListener('click', function(e) {
        e.preventDefault();
        document.getElementById('signup-section').style.display = 'none';
        document.getElementById('login-section').style.display = 'block';
    });

    document.getElementById('show-signup').addEventListener('click', function(e) {
        e.preventDefault();
        document.getElementById('login-section').style.display = 'none';
        document.getElementById('signup-section').style.display = 'block';
    });
} catch (e) {
    console.error('Error setting up toggle listeners:', e);
}

// Sign Up functionality
try {
    document.getElementById('signup-form').addEventListener('submit', function(e) {
        e.preventDefault();
        const username = document.getElementById('signup-username').value;
        const password = document.getElementById('signup-password').value;

        if (!username || !password) {
            alert('Please enter both username and password!');
            return;
        }

        if (users.find(user => user.username === username)) {
            alert('Username already exists!');
            return;
        }

        users.push({ username, password });
        localStorage.setItem('users', JSON.stringify(users));
        alert('Sign up successful! Please login.');
        document.getElementById('signup-section').style.display = 'none';
        document.getElementById('login-section').style.display = 'block';
    });
} catch (e) {
    console.error('Error in signup functionality:', e);
}

// Login functionality
try {
    document.getElementById('login-form').addEventListener('submit', function(e) {
        e.preventDefault();
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;

        console.log('Login attempt with:', { username, password });

        if (!username || !password) {
            alert('Please enter both username and password!');
            return;
        }

        const user = users.find(u => u.username === username && u.password === password);
        if (user) {
            console.log('Login successful for:', username);
            document.getElementById('auth-section').style.display = 'none';
            document.getElementById('houses-section').style.display = 'block';
            displayHouses();
        } else {
            alert('Invalid username or password!');
            console.log('Login failed - no matching user found');
        }
    });
} catch (e) {
    console.error('Error in login functionality:', e);
}

// Display houses
function displayHouses() {
    try {
        const housesList = document.getElementById('houses-list');
        housesList.innerHTML = '';

        const filter = document.getElementById('location-filter').value.toLowerCase();

        houses.forEach(house => {
            if (house.location.toLowerCase().includes(filter)) {
                const houseDiv = document.createElement('div');
                houseDiv.className = 'house-card' + (house.booked ? ' booked' : '');

                // Create image gallery
                let imageGallery = '<div class="house-gallery">';
                house.images.forEach(image => {
                    imageGallery += `<img src="${image}" alt="${house.location} image">`;
                });
                imageGallery += '</div>';

                houseDiv.innerHTML = `
                    ${imageGallery}
                    <p>Location: ${house.location}</p>
                    <p>Price: $${house.price}/night</p>
                    <p>Status: ${house.booked ? 'Booked' : 'Available'}</p>
                    ${!house.booked ? `<button onclick="bookHouse(${house.id})">Book Now</button>` : ''}
                `;
                housesList.appendChild(houseDiv);
            }
        });
    } catch (e) {
        console.error('Error displaying houses:', e);
    }
}

// Filter houses by location
try {
    document.getElementById('location-filter').addEventListener('input', displayHouses);
} catch (e) {
    console.error('Error setting up filter listener:', e);
}

// Book a house
function bookHouse(houseId) {
    try {
        const house = houses.find(h => h.id === houseId);
        if (house && !house.booked) {
            if (confirm(`Pay $50 to reserve ${house.location}?`)) {
                house.booked = true;
                displayHouses();
                alert('House booked successfully!');
            }
        }
    } catch (e) {
        console.error('Error booking house:', e);
    }
}