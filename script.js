document.querySelectorAll("[data-mobile-menu-toggle]").forEach((button) => {
  const navWrap = button.closest(".nav-wrap");
  const navigation = navWrap?.querySelector(".main-nav");
  if (!navWrap || !navigation) {
    console.error("Could not initialize the mobile navigation.");
    return;
  }
  const setMenuOpen = (isOpen) => {
    navWrap.classList.toggle("mobile-menu-open", isOpen);
    button.setAttribute("aria-expanded", String(isOpen));
    button.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
  };
  button.addEventListener("click", () => {
    setMenuOpen(button.getAttribute("aria-expanded") !== "true");
  });
  navigation.addEventListener("click", (event) => {
    if (event.target.closest("a")) setMenuOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setMenuOpen(false);
  });
});

const searchForm = document.querySelector(".search-box");
const searchInput = searchForm?.querySelector("input");

searchForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const search = searchInput?.value.trim() || "";
  window.location.href = `browse.html?search=${encodeURIComponent(search)}`;
});

document.querySelectorAll(".heart").forEach((button) => {
  button.addEventListener("click", () => {
    button.classList.toggle("saved");
    button.textContent = button.classList.contains("saved") ? "♥" : "♡";
  });
});

const reservationStatusLabels = {
  pending: "Pending",
  accepted: "Accepted",
  ready: "Ready for pickup",
  completed: "Completed",
  cancelled: "Cancelled"
};

function isValidReservationStatus(status) {
  return typeof status === "string" &&
    Object.prototype.hasOwnProperty.call(reservationStatusLabels, status);
}

function groupReservationItems(items) {
  const itemsByGrower = new Map();
  items.forEach((item) => {
    const grower = typeof item.grower === "string" && item.grower.trim()
      ? item.grower.trim()
      : "Unknown grower";
    if (!itemsByGrower.has(grower)) itemsByGrower.set(grower, []);
    itemsByGrower.get(grower).push(item);
  });
  return Array.from(itemsByGrower, ([grower, growerItems]) => ({
    grower,
    items: growerItems,
    status: "pending"
  }));
}

function normalizeReservation(reservation) {
  if (!reservation || typeof reservation.reference !== "string" ||
      !Array.isArray(reservation.items)) {
    throw new Error("Saved reservation history is not in the expected format.");
  }
  const growerOrders = reservation.growerOrders === undefined
    ? groupReservationItems(reservation.items)
    : reservation.growerOrders;
  if (!Array.isArray(growerOrders) || !growerOrders.every((growerOrder) =>
    growerOrder && typeof growerOrder.grower === "string" &&
    Array.isArray(growerOrder.items) &&
    isValidReservationStatus(
      growerOrder.status === undefined ? "pending" : growerOrder.status
    )
  )) {
    throw new Error("Saved grower reservation data is not in the expected format.");
  }
  return {
    ...reservation,
    growerOrders: growerOrders.map((growerOrder) => ({
      ...growerOrder,
      status: growerOrder.status === undefined ? "pending" : growerOrder.status
    }))
  };
}

const orderStateStorageKey = "tanigo-order-state";
let orderState = { cart: [], lastReservation: null, reservations: [] };
let orderStateError = "";
try {
  const savedOrderState = localStorage.getItem(orderStateStorageKey);
  if (savedOrderState !== null) {
    const parsedOrderState = JSON.parse(savedOrderState);
    if (!parsedOrderState || !Array.isArray(parsedOrderState.cart) ||
        !parsedOrderState.cart.every((item) =>
          item && typeof item.id === "string" && Number.isInteger(Number(item.quantity)) &&
          Number(item.quantity) > 0
        )) {
      throw new Error("Saved reservation data is not in the expected format.");
    }
    if (parsedOrderState.reservations !== undefined && !Array.isArray(parsedOrderState.reservations)) {
      throw new Error("Saved reservation history is not in the expected format.");
    }
    const reservations = (parsedOrderState.reservations || []).map(normalizeReservation);
    let lastReservation = null;
    if (parsedOrderState.lastReservation) {
      lastReservation = normalizeReservation(parsedOrderState.lastReservation);
      const lastReservationIndex = reservations.findIndex(
        (reservation) => reservation.reference === lastReservation.reference
      );
      if (lastReservationIndex >= 0) {
        reservations[lastReservationIndex] = lastReservation;
      } else {
        reservations.push(lastReservation);
      }
    } else if (reservations.length > 0) {
      lastReservation = reservations[reservations.length - 1];
    }
    orderState = {
      cart: parsedOrderState.cart,
      lastReservation,
      reservations
    };
  }
} catch (error) {
  orderStateError = error.message || "Could not load saved reservation data.";
  console.error("Could not load the reservation cart.", error);
}

function updateCartCount() {
  const itemCount = orderState.cart.reduce((total, item) => total + Number(item.quantity), 0);
  document.querySelectorAll(".cart-count").forEach((badge) => {
    badge.textContent = String(itemCount);
  });
}

updateCartCount();

function bindAddToCart(button) {
  button.addEventListener("click", () => {
    const originalText = button.dataset.originalText || button.textContent;
    const originalLabel = button.dataset.originalLabel || button.getAttribute("aria-label") || originalText;
    button.dataset.originalText = originalText;
    button.dataset.originalLabel = originalLabel;
    const quantity = Number(button.dataset.quantity) || 1;
    const productId = button.dataset.productId || getProductIdFromButton(button);
    const result = addProductToReservationCart(productId, quantity);
    button.textContent = result.ok ? "✓" : "!";
    button.setAttribute("aria-label", result.ok ? originalLabel : result.message);
    button.title = result.ok ? "Added to reservation summary" : result.message;
    button.style.background = result.ok ? "#285b42" : "#a63d2b";
    button.style.color = "white";
    window.setTimeout(() => {
      button.textContent = originalText;
      button.setAttribute("aria-label", originalLabel);
      button.title = "";
      button.style.background = "";
      button.style.color = "";
    }, 900);
  });
}

document.querySelectorAll(".add-button, .grower-card-bottom > button").forEach(bindAddToCart);

const browseSearch = document.querySelector("[data-browse-search]");
const growerCards = [...document.querySelectorAll(".grower-card")];
const locationFilter = document.querySelector("[data-location-filter]");
const pickupFilter = document.querySelector("[data-pickup-filter]");
const priceSort = document.querySelector("[data-price-sort]");
const clearFilters = document.querySelector("[data-clear-filters]");
const emptyBrowseMessage = document.querySelector("[data-browse-empty]");
const productsContainer = document.querySelector(".browse-products");
const browseParams = new URLSearchParams(window.location.search);
const availableCategories = new Set(
  [...document.querySelectorAll(".filter-pills button")].map((button) => button.dataset.category)
);
const requestedCategory = browseParams.get("category") || "all";
let selectedCategory = availableCategories.has(requestedCategory) ? requestedCategory : "all";

if (browseSearch && browseParams.has("search")) {
  browseSearch.value = browseParams.get("search");
}
if (browseSearch && window.location.hash === "#browse-search") {
  browseSearch.focus();
}
document.querySelector(".filter-pills button.active")?.classList.remove("active");
document.querySelector(`.filter-pills button[data-category="${selectedCategory}"]`)?.classList.add("active");

function applyBrowseFilters() {
  const query = browseSearch?.value.trim().toLowerCase() || "";
  const location = locationFilter?.value || "all";
  const pickup = pickupFilter?.value || "all";

  growerCards.forEach((card) => {
    const productName = card.querySelector("h2")?.textContent.toLowerCase() || "";
    const growerName = card.querySelector(".grower-name")?.textContent.toLowerCase() || "";
    const matchesName = !query || productName.includes(query) || growerName.includes(query);
    const matchesCategory = selectedCategory === "all" || card.dataset.category === selectedCategory;
    const matchesLocation = location === "all" || card.dataset.location === location;
    const matchesPickup = pickup === "all" || card.dataset.pickup?.split(" ").includes(pickup);
    card.hidden = !(matchesName && matchesCategory && matchesLocation && matchesPickup);
  });
  if (emptyBrowseMessage) {
    emptyBrowseMessage.hidden = growerCards.some((card) => !card.hidden);
  }

  const sortOrder = priceSort?.value;
  if (productsContainer && sortOrder === "default") {
    growerCards.forEach((card) => productsContainer.append(card));
  } else if (productsContainer) {
    const sortedCards = [...growerCards].sort((a, b) => {
      const difference = Number(a.dataset.price) - Number(b.dataset.price);
      return sortOrder === "low-high" ? difference : -difference;
    });
    sortedCards.forEach((card) => productsContainer.append(card));
  }
}

browseSearch?.addEventListener("input", applyBrowseFilters);
locationFilter?.addEventListener("change", applyBrowseFilters);
pickupFilter?.addEventListener("change", applyBrowseFilters);
priceSort?.addEventListener("change", applyBrowseFilters);

clearFilters?.addEventListener("click", () => {
  if (browseSearch) browseSearch.value = "";
  if (locationFilter) locationFilter.value = "all";
  if (pickupFilter) pickupFilter.value = "all";
  if (priceSort) priceSort.value = "default";
  selectedCategory = "all";
  document.querySelector(".filter-pills button.active")?.classList.remove("active");
  document.querySelector('.filter-pills button[data-category="all"]')?.classList.add("active");
  applyBrowseFilters();
});

document.querySelectorAll(".filter-pills button").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelector(".filter-pills button.active")?.classList.remove("active");
    button.classList.add("active");
    selectedCategory = button.dataset.category;
    applyBrowseFilters();
  });
});

const productDetails = {
  "organic-kailan": {
    name: "Organic Kailan",
    category: "Vegetables",
    grower: "Ranau Organic Farm",
    location: "Ranau",
    price: 8.5,
    unit: "/ bundle",
    quantity: "18 bundles",
    stock: 18,
    pickup: "Monday & Thursday",
    image: "https://images.unsplash.com/photo-1576045057995-568f588f82fb?auto=format&fit=crop&w=900&q=88",
    description: "Crisp, locally grown kailan harvested by a fictional family farm in the cool highlands of Ranau."
  },
  "sabah-pineapple": {
    name: "Sabah Pineapple",
    category: "Fruits",
    grower: "Keningau Fruitiers",
    location: "Keningau",
    price: 6,
    unit: "/ piece",
    quantity: "32 pieces",
    stock: 32,
    pickup: "Tuesday & Saturday",
    image: "https://images.unsplash.com/photo-1550258987-190a2d41a8ba?auto=format&fit=crop&w=900&q=88",
    description: "Sweet, sun-ripened pineapple from a fictional Keningau fruit-growing collective."
  },
  "highland-tomatoes": {
    name: "Highland Tomatoes",
    category: "Vegetables",
    grower: "Tambunan Highlands",
    location: "Tambunan",
    price: 5.5,
    unit: "/ 500g",
    quantity: "24 packs",
    stock: 24,
    pickup: "Wednesday & Friday",
    image: "https://images.unsplash.com/photo-1592924357228-91a4daadcfea?auto=format&fit=crop&w=900&q=88",
    description: "Juicy highland tomatoes grown in the fertile fields of Tambunan by a fictional local grower."
  },
  "golden-pisang": {
    name: "Golden Pisang",
    category: "Fruits",
    grower: "Beaufort Banana Grove",
    location: "Beaufort",
    price: 7.2,
    unit: "/ bunch",
    quantity: "15 bunches",
    stock: 15,
    pickup: "Monday & Friday",
    image: "https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?auto=format&fit=crop&w=900&q=88",
    description: "A naturally sweet bunch of bananas, harvested by a fictional family-run grove in Beaufort."
  },
  "wild-pandan": {
    name: "Wild Pandan",
    category: "Herbs",
    grower: "Tuaran Garden Herbs",
    location: "Tuaran",
    price: 4.5,
    unit: "/ bundle",
    quantity: "40 bundles",
    stock: 40,
    pickup: "Tuesday & Thursday",
    image: "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/fc/Leaves_of_Pandanus_amaryllifolius.jpg/960px-Leaves_of_Pandanus_amaryllifolius.jpg",
    imageCredit: '<a href="https://commons.wikimedia.org/wiki/File:Leaves_of_Pandanus_amaryllifolius.jpg" target="_blank" rel="noopener">Pandan leaves by MKankesh</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>',
    description: "Fragrant fresh pandan leaves gathered for cooking and drinks by a fictional Tuaran herb grower."
  },
  "local-pumpkin": {
    name: "Local Pumpkin",
    category: "Vegetables",
    grower: "Kota Belud Fields",
    location: "Kota Belud",
    price: 9.8,
    unit: "/ kg",
    quantity: "12 kg",
    stock: 12,
    pickup: "Wednesday & Saturday",
    image: "https://images.unsplash.com/photo-1570586437263-ab629fccc818?auto=format&fit=crop&w=900&q=88",
    description: "Locally grown pumpkin from the fields of Kota Belud, offered by a fictional Sabah farming family."
  },
  "chilli-seedlings": {
    name: "Chilli Seedlings",
    category: "Plants",
    grower: "Penampang Plant House",
    location: "Penampang",
    price: 3.5,
    unit: "/ pot",
    quantity: "26 pots",
    stock: 26,
    pickup: "Monday & Thursday",
    image: "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/35/Chilli_plant_sprouting.jpg/500px-Chilli_plant_sprouting.jpg",
    imageCredit: '<a href="https://commons.wikimedia.org/wiki/File:Chilli_plant_sprouting.jpg" target="_blank" rel="noopener">Chilli sprout by Scientific apostle</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>',
    description: "Young chilli plants ready for your garden, nurtured by a fictional plant nursery in Penampang."
  },
  "hill-durian": {
    name: "Hill Durian",
    category: "Fruits",
    grower: "Tenom Orchard Collective",
    location: "Tenom",
    price: 38,
    unit: "/ piece",
    quantity: "8 pieces",
    stock: 8,
    pickup: "Thursday & Saturday",
    image: "https://upload.wikimedia.org/wikipedia/commons/0/0b/Durian_fruit_opened_PJ_DSC_0802.jpg",
    description: "Seasonal hill durian from a fictional orchard collective in Tenom."
  },
  "hill-padi-rice": {
    name: "Hill Padi Rice",
    category: "Rice & Grains",
    grower: "Tuaran Heritage Rice",
    location: "Tuaran",
    price: 18,
    unit: "/ 2kg",
    quantity: "20 bags",
    stock: 20,
    pickup: "Tuesday & Saturday",
    image: "https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=900&q=88",
    description: "A fragrant hill padi rice from a fictional Tuaran heritage grower."
  }
};

const publishedProductsKey = "tanigo-published-products";

function readPublishedProducts() {
  const savedProducts = localStorage.getItem(publishedProductsKey);
  if (savedProducts === null) return [];
  const products = JSON.parse(savedProducts);
  if (!Array.isArray(products)) {
    throw new Error("Published product data is not in the expected format.");
  }
  return products;
}

function getProductIdFromButton(button) {
  const card = button.closest(".product-card, .grower-card");
  const productLink = card?.querySelector('a[href*="product.html?id="]');
  return productLink
    ? new URL(productLink.href, window.location.href).searchParams.get("id")
    : "";
}

function getReservableProduct(productId) {
  if (!productId) return null;
  const product = productDetails[productId] ||
    readPublishedProducts().find((listing) => listing.id === productId);
  if (!product) return null;
  const stockUnit = product.stockUnit ||
    String(product.quantity || "").replace(/^[\d,.]+\s*/, "");
  return {
    id: productId,
    name: product.name,
    grower: product.grower,
    price: Number(product.price),
    priceUnit: product.priceUnit || String(product.unit || "").replace(/^\/\s*/, ""),
    stock: Number(product.stock),
    stockUnit,
    location: product.location,
    pickup: product.pickup,
    image: product.image || ""
  };
}

function saveOrderState(nextState) {
  try {
    localStorage.setItem(orderStateStorageKey, JSON.stringify(nextState));
    orderState = nextState;
    orderStateError = "";
    updateCartCount();
    return true;
  } catch (error) {
    console.error("Could not save reservation data.", error);
    return false;
  }
}

function updateGrowerReservationStatus(reference, grower, status) {
  if (!isValidReservationStatus(status)) {
    return { ok: false, message: "Choose a valid reservation status." };
  }
  const reservationIndex = orderState.reservations.findIndex(
    (reservation) => reservation.reference === reference
  );
  if (reservationIndex < 0) {
    return { ok: false, message: "That reservation could not be found." };
  }
  const reservation = orderState.reservations[reservationIndex];
  if (!reservation.growerOrders.some((growerOrder) => growerOrder.grower === grower)) {
    return { ok: false, message: "That grower reservation could not be found." };
  }
  const updatedReservation = {
    ...reservation,
    growerOrders: reservation.growerOrders.map((growerOrder) =>
      growerOrder.grower === grower ? { ...growerOrder, status } : growerOrder
    )
  };
  const reservations = orderState.reservations.map((savedReservation, index) =>
    index === reservationIndex ? updatedReservation : savedReservation
  );
  const lastReservation = orderState.lastReservation?.reference === reference
    ? updatedReservation
    : orderState.lastReservation;
  if (!saveOrderState({ ...orderState, lastReservation, reservations })) {
    return { ok: false, message: "Could not save the reservation status. Check browser storage and try again." };
  }
  return { ok: true };
}

function addProductToReservationCart(productId, requestedQuantity) {
  if (orderStateError) {
    return { ok: false, message: `Could not load reservation cart: ${orderStateError}` };
  }
  let product;
  try {
    product = getReservableProduct(productId);
  } catch (error) {
    console.error("Could not load product for reservation.", error);
    return { ok: false, message: "Could not load this product." };
  }
  if (!product) return { ok: false, message: "This product is no longer available." };
  if (!Number.isFinite(product.stock) || product.stock <= 0) {
    return { ok: false, message: "This product is out of stock." };
  }

  const currentItem = orderState.cart.find((item) => item.id === product.id);
  const currentQuantity = Number(currentItem?.quantity) || 0;
  const quantity = Math.max(1, Math.floor(Number(requestedQuantity) || 1));
  const nextQuantity = Math.min(product.stock, currentQuantity + quantity);
  if (nextQuantity === currentQuantity) {
    return { ok: false, message: "All available stock is already in your reservation." };
  }
  const nextCart = currentItem
    ? orderState.cart.map((item) => item.id === product.id ? { ...item, quantity: nextQuantity } : item)
    : [...orderState.cart, { id: product.id, quantity: nextQuantity }];
  if (!saveOrderState({ ...orderState, cart: nextCart })) {
    return { ok: false, message: "Could not save your reservation. Check browser storage and try again." };
  }
  return { ok: true, message: "Added to reservation summary." };
}

function categorySlug(category) {
  return category.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function pickupDayCodes(pickup) {
  const aliases = {
    Mon: ["mon", "monday"],
    Tue: ["tue", "tuesday"],
    Wed: ["wed", "wednesday"],
    Thu: ["thu", "thursday"],
    Fri: ["fri", "friday"],
    Sat: ["sat", "saturday"],
    Sun: ["sun", "sunday"]
  };
  return Object.entries(aliases)
    .filter(([, names]) => names.some((name) => pickup.toLowerCase().includes(name)))
    .map(([code]) => code)
    .join(" ");
}

function createPublishedProductCard(product) {
  const card = document.createElement("article");
  card.className = "grower-card";
  card.dataset.category = categorySlug(product.category);
  card.dataset.location = product.location;
  card.dataset.pickup = pickupDayCodes(product.pickup);
  card.dataset.price = String(product.price);

  const imageContainer = document.createElement("div");
  imageContainer.className = "grower-card-image";
  const imageLink = document.createElement("a");
  imageLink.href = `product.html?id=${encodeURIComponent(product.id)}`;
  if (product.image) {
    const image = document.createElement("img");
    image.src = product.image;
    image.alt = product.name;
    imageLink.append(image);
  } else {
    const placeholder = document.createElement("span");
    placeholder.className = "grower-image-placeholder";
    placeholder.setAttribute("aria-hidden", "true");
    placeholder.textContent = "🌱";
    imageLink.append(placeholder);
  }
  imageContainer.append(imageLink);

  const location = document.createElement("span");
  location.className = "grower-location";
  location.textContent = product.location;
  imageContainer.append(location);
  card.append(imageContainer);

  const info = document.createElement("div");
  info.className = "grower-card-info";
  const growerName = document.createElement("span");
  growerName.className = "grower-name";
  growerName.textContent = product.grower;
  const title = document.createElement("h2");
  const titleLink = document.createElement("a");
  titleLink.href = imageLink.href;
  titleLink.textContent = product.name;
  title.append(titleLink);
  const details = document.createElement("div");
  details.className = "product-details";
  const quantity = document.createElement("span");
  quantity.textContent = `${product.stock} ${product.stockUnit} available`;
  const pickup = document.createElement("span");
  pickup.textContent = `Pickup: ${product.pickup}`;
  details.append(quantity, pickup);

  const bottom = document.createElement("div");
  bottom.className = "grower-card-bottom";
  const price = document.createElement("div");
  const priceAmount = document.createElement("strong");
  priceAmount.textContent = `RM ${Number(product.price).toFixed(2)}`;
  const priceUnit = document.createElement("span");
  priceUnit.textContent = `/ ${product.priceUnit}`;
  price.append(priceAmount, document.createElement("br"), priceUnit);
  const addButton = document.createElement("button");
  addButton.className = "add-button";
  addButton.type = "button";
  addButton.dataset.productId = product.id;
  addButton.setAttribute("aria-label", `Add ${product.name} to reservation summary`);
  addButton.textContent = "+";
  bindAddToCart(addButton);
  bottom.append(price, addButton);
  info.append(growerName, title, details, bottom);
  card.append(info);
  return card;
}

if (productsContainer) {
  try {
    readPublishedProducts().forEach((product) => {
      const card = createPublishedProductCard(product);
      productsContainer.append(card);
      growerCards.push(card);
      if (locationFilter && product.location &&
          ![...locationFilter.options].some((option) => option.value === product.location)) {
        const option = document.createElement("option");
        option.value = product.location;
        option.textContent = product.location;
        locationFilter.append(option);
      }
    });
    applyBrowseFilters();
  } catch (error) {
    console.error("Could not load published produce.", error);
  }
}

const productDetail = document.querySelector("[data-product-detail]");
if (productDetail) {
  const productId = new URLSearchParams(window.location.search).get("id");
  let product = productDetails[productId];
  if (!product) {
    try {
      const publishedProduct = readPublishedProducts().find((listing) => listing.id === productId);
      if (publishedProduct) {
        product = {
          ...publishedProduct,
          unit: `/ ${publishedProduct.priceUnit}`,
          quantity: `${publishedProduct.stock} ${publishedProduct.stockUnit}`
        };
      }
    } catch (error) {
      console.error("Could not load published product details.", error);
    }
  }
  if (!product) {
    productDetail.hidden = true;
    document.querySelector("[data-product-not-found]").hidden = false;
    document.title = "Product Not Found | TaniGo";
  } else {
    document.title = `${product.name} | TaniGo`;
    const productImage = productDetail.querySelector("[data-product-image]");
    const productImagePlaceholder = productDetail.querySelector("[data-product-placeholder]");
    if (product.image) {
      productImage.src = product.image;
      productImage.alt = product.name;
      productImage.hidden = false;
      productImagePlaceholder.hidden = true;
    } else {
      productImage.hidden = true;
      productImagePlaceholder.hidden = false;
    }
    productDetail.querySelector("[data-product-location]").textContent = product.location;
    productDetail.querySelector("[data-product-category]").textContent = product.category;
    productDetail.querySelector("[data-product-name]").textContent = product.name;
    productDetail.querySelector("[data-product-grower]").textContent = product.grower;
    productDetail.querySelector("[data-product-price]").textContent = `RM ${product.price.toFixed(2)}`;
    productDetail.querySelector("[data-product-unit]").textContent = product.unit;
    productDetail.querySelector("[data-product-description]").textContent = product.description;
    productDetail.querySelector("[data-product-quantity]").textContent = product.quantity;
    productDetail.querySelector("[data-product-pickup]").textContent = product.pickup;
    productDetail.querySelector("[data-product-location-text]").textContent = product.location;
    document.querySelector("[data-product-crumb]").textContent = product.name;
    const quantityInput = productDetail.querySelector("[data-product-quantity-input]");
    const addToCartButton = productDetail.querySelector("[data-product-add]");
    addToCartButton.dataset.productId = productId;
    quantityInput.max = String(product.stock);
    addToCartButton.setAttribute("aria-label", `Add ${product.name} to cart`);
    function updateProductTotal() {
      if (product.stock <= 0) {
        quantityInput.value = "0";
        quantityInput.disabled = true;
        addToCartButton.disabled = true;
        addToCartButton.dataset.quantity = "0";
        productDetail.querySelector("[data-product-total]").textContent = "RM 0.00";
        return;
      }
      const requestedQuantity = Number(quantityInput.value);
      const quantity = Number.isFinite(requestedQuantity)
        ? Math.min(product.stock, Math.max(1, Math.floor(requestedQuantity)))
        : 1;
      quantityInput.value = String(quantity);
      addToCartButton.dataset.quantity = String(quantity);
      productDetail.querySelector("[data-product-total]").textContent =
        `RM ${(product.price * quantity).toFixed(2)}`;
    }
    quantityInput.addEventListener("input", updateProductTotal);
    updateProductTotal();
    if (product.imageCredit) {
      const imageCredit = productDetail.querySelector("[data-product-image-credit]");
      imageCredit.innerHTML = product.imageCredit;
      imageCredit.hidden = false;
    }
  }
}

const orderWorkspace = document.querySelector("[data-order-workspace]");
if (orderWorkspace) {
  const orderItemsContainer = orderWorkspace.querySelector("[data-order-items]");
  const emptyOrderMessage = orderWorkspace.querySelector("[data-order-empty]");
  const orderMessage = orderWorkspace.querySelector("[data-order-message]");
  const checkoutButton = orderWorkspace.querySelector("[data-go-checkout]");
  const reservationConfirmation = document.querySelector("[data-reservation-confirmation]");
  const confirmationItems = reservationConfirmation.querySelector("[data-confirmation-items]");

  function showOrderMessage(text, isError) {
    orderMessage.textContent = text;
    orderMessage.classList.toggle("error", Boolean(isError));
  }

  function renderReservationConfirmation(reservation) {
    if (!reservation || !Array.isArray(reservation.items)) {
      showOrderMessage("The saved reservation summary is unavailable.", true);
      return;
    }
    const confirmationStatus = document.querySelector("[data-confirmation-status]");
    if (reservation.paymentMethod === "cash-on-pickup") {
      confirmationStatus.textContent = "Reservation confirmed. Pay cash to the grower at pickup.";
    } else if (reservation.paymentMethod === "online-banking" || reservation.paymentMethod === "e-wallet") {
      confirmationStatus.textContent =
        `Simulated payment confirmed with ${reservation.paymentMethodLabel}. No real payment was processed.`;
    } else {
      confirmationStatus.textContent = "Reservation saved. No payment was processed.";
    }
    document.querySelector("[data-reservation-reference]").textContent = reservation.reference;
    document.querySelector("[data-confirmation-total]").textContent =
      `RM ${Number(reservation.total).toFixed(2)}`;
    document.querySelector("[data-confirmation-payment]").textContent =
      reservation.paymentMethodLabel || "Not specified";
    confirmationItems.replaceChildren();
    reservation.items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "confirmation-item";
      const name = document.createElement("strong");
      name.textContent = `${item.name} × ${item.quantity}`;
      const pickup = document.createElement("span");
      const growerOrder = reservation.growerOrders?.find((order) => order.grower === item.grower);
      const status = reservationStatusLabels[growerOrder?.status] || "Pending";
      pickup.textContent =
        `${item.grower} · ${item.location} · Pickup: ${item.pickup} · Status: ${status}`;
      const price = document.createElement("strong");
      price.textContent = `RM ${(Number(item.price) * Number(item.quantity)).toFixed(2)}`;
      row.append(name, pickup, price);
      confirmationItems.append(row);
    });
  }

  function updateOrderTotals() {
    let itemCount = 0;
    let orderTotal = 0;
    let hasUnavailableItems = false;
    orderState.cart.forEach((cartItem) => {
      const quantity = Number(cartItem.quantity);
      itemCount += quantity;
      let product;
      try {
        product = getReservableProduct(cartItem.id);
      } catch (error) {
        console.error("Could not calculate a reserved product.", error);
      }
      if (!product || product.stock <= 0 || quantity > product.stock) {
        hasUnavailableItems = true;
        return;
      }
      orderTotal += product.price * quantity;
    });
    orderWorkspace.querySelector("[data-order-item-count]").textContent = String(itemCount);
    orderWorkspace.querySelector("[data-order-total]").textContent = `RM ${orderTotal.toFixed(2)}`;
    checkoutButton.disabled =
      orderStateError !== "" || orderState.cart.length === 0 || hasUnavailableItems;
  }

  function renderOrderPage() {
    if (orderStateError) {
      showOrderMessage(`Could not load reservation cart: ${orderStateError}`, true);
    }
    if (orderState.cart.length === 0 && orderState.lastReservation) {
      orderWorkspace.hidden = true;
      reservationConfirmation.hidden = false;
      renderReservationConfirmation(orderState.lastReservation);
      return;
    }
    orderWorkspace.hidden = false;
    reservationConfirmation.hidden = true;
    orderItemsContainer.replaceChildren();
    emptyOrderMessage.hidden = orderState.cart.length > 0;

    orderState.cart.forEach((cartItem) => {
      const quantity = Number(cartItem.quantity);
      let product;
      try {
        product = getReservableProduct(cartItem.id);
      } catch (error) {
        console.error("Could not load a reserved product.", error);
      }

      const row = document.createElement("article");
      row.className = "order-item";
      const imageContainer = document.createElement("div");
      imageContainer.className = "order-item-image";
      const image = document.createElement(product?.image ? "img" : "span");
      if (product?.image) {
        image.src = product.image;
        image.alt = product.name;
      } else {
        image.className = "grower-image-placeholder";
        image.setAttribute("aria-hidden", "true");
        image.textContent = "🌱";
      }
      imageContainer.append(image);
      row.append(imageContainer);

      const itemInfo = document.createElement("div");
      itemInfo.className = "order-item-info";
      const name = document.createElement("h3");
      name.textContent = product?.name || "Product unavailable";
      const grower = document.createElement("span");
      grower.textContent = product?.grower || "This listing may have been removed.";
      const pickup = document.createElement("span");
      pickup.textContent = product ? `${product.location} · Pickup: ${product.pickup}` : "Remove this item to continue.";
      itemInfo.append(name, grower, pickup);
      row.append(itemInfo);

      const itemControls = document.createElement("div");
      itemControls.className = "order-item-controls";
      if (product) {
        const unitPrice = document.createElement("span");
        unitPrice.className = "order-unit-price";
        unitPrice.textContent = `RM ${product.price.toFixed(2)} / ${product.priceUnit}`;
        const quantityLabel = document.createElement("label");
        quantityLabel.textContent = "Quantity";
        const quantityInput = document.createElement("input");
        quantityInput.type = "number";
        quantityInput.min = "1";
        quantityInput.max = String(Math.max(1, product.stock));
        quantityInput.step = "1";
        quantityInput.value = String(quantity);
        quantityInput.disabled = product.stock <= 0;
        quantityInput.dataset.quantityId = product.id;
        quantityInput.setAttribute("aria-label", `Quantity for ${product.name}`);
        quantityLabel.append(quantityInput);
        itemControls.append(unitPrice, quantityLabel);

        const lineTotal = document.createElement("strong");
        lineTotal.className = "order-line-total";
        lineTotal.textContent = `RM ${(product.price * quantity).toFixed(2)}`;
        itemControls.append(lineTotal);
        if (product.stock <= 0 || quantity > product.stock) {
          const warning = document.createElement("span");
          warning.className = "order-stock-warning";
          warning.textContent = product.stock <= 0
            ? "Out of stock"
            : `Only ${product.stock} ${product.stockUnit} available`;
          itemControls.append(warning);
        }
      }

      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "remove-order-item";
      removeButton.dataset.removeId = cartItem.id;
      removeButton.textContent = "Remove";
      itemControls.append(removeButton);
      row.append(itemControls);
      orderItemsContainer.append(row);
    });
    updateOrderTotals();
  }

  orderItemsContainer.addEventListener("input", (event) => {
    const input = event.target.closest("[data-quantity-id]");
    if (!input || input.value === "") return;
    let product;
    try {
      product = getReservableProduct(input.dataset.quantityId);
    } catch (error) {
      console.error("Could not load a reserved product.", error);
      showOrderMessage("Could not load this product.", true);
      return;
    }
    if (!product || product.stock <= 0) {
      showOrderMessage("This product is no longer available. Remove it to continue.", true);
      return;
    }
    const requestedQuantity = Number(input.value);
    const quantity = Number.isFinite(requestedQuantity)
      ? Math.min(product.stock, Math.max(1, Math.floor(requestedQuantity)))
      : 1;
    const nextCart = orderState.cart.map((item) =>
      item.id === product.id ? { ...item, quantity } : item
    );
    if (!saveOrderState({ ...orderState, cart: nextCart })) {
      showOrderMessage("Could not update your reservation. Check browser storage and try again.", true);
      renderOrderPage();
      return;
    }
    input.value = String(quantity);
    input.closest(".order-item").querySelector(".order-line-total").textContent =
      `RM ${(product.price * quantity).toFixed(2)}`;
    const quantityAdjusted = quantity !== requestedQuantity;
    const adjustmentMessage = requestedQuantity > product.stock
      ? `Quantity limited to ${product.stock} available.`
      : requestedQuantity < 1
        ? "Quantity must be at least one."
        : "Quantity must be a whole number.";
    showOrderMessage(quantityAdjusted ? adjustmentMessage : "", quantityAdjusted);
    updateOrderTotals();
  });

  orderItemsContainer.addEventListener("change", (event) => {
    const input = event.target.closest("[data-quantity-id]");
    if (!input) return;
    const productId = input.dataset.quantityId;
    let product;
    try {
      product = getReservableProduct(productId);
    } catch (error) {
      console.error("Could not load a reserved product.", error);
      showOrderMessage("Could not load this product.", true);
      renderOrderPage();
      return;
    }
    if (!product || product.stock <= 0) {
      showOrderMessage("This product is no longer available. Remove it to continue.", true);
      renderOrderPage();
      return;
    }
    const requestedQuantity = Number(input.value);
    const quantity = Number.isFinite(requestedQuantity)
      ? Math.min(product.stock, Math.max(1, Math.floor(requestedQuantity)))
      : 1;
    const nextCart = orderState.cart.map((item) =>
      item.id === productId ? { ...item, quantity } : item
    );
    if (saveOrderState({ ...orderState, cart: nextCart })) {
      showOrderMessage("", false);
    } else {
      showOrderMessage("Could not update your reservation. Check browser storage and try again.", true);
    }
    renderOrderPage();
  });

  orderItemsContainer.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-id]");
    if (!button) return;
    const nextCart = orderState.cart.filter((item) => item.id !== button.dataset.removeId);
    if (saveOrderState({ ...orderState, cart: nextCart })) {
      showOrderMessage("Product removed from your reservation summary.", false);
    } else {
      showOrderMessage("Could not update your reservation. Check browser storage and try again.", true);
    }
    renderOrderPage();
  });

  checkoutButton.addEventListener("click", () => {
    for (const cartItem of orderState.cart) {
      let product;
      try {
        product = getReservableProduct(cartItem.id);
      } catch (error) {
        console.error("Could not load a reserved product.", error);
      }
      const quantity = Number(cartItem.quantity);
      if (!product || product.stock <= 0 || quantity > product.stock) {
        showOrderMessage("One or more products are no longer available in the requested quantity.", true);
        renderOrderPage();
        return;
      }
    }
    window.location.href = "checkout.html";
  });

  renderOrderPage();
}

const buyerReservationsPage = document.querySelector("[data-buyer-reservations-page]");
if (buyerReservationsPage) {
  const reservationList = buyerReservationsPage.querySelector("[data-buyer-reservations]");
  const emptyMessage = buyerReservationsPage.querySelector("[data-reservations-empty]");
  const errorMessage = buyerReservationsPage.querySelector("[data-reservations-error]");

  if (orderStateError) {
    errorMessage.textContent = `Could not load reservations: ${orderStateError}`;
    errorMessage.hidden = false;
    emptyMessage.hidden = true;
  } else {
    const reservations = [...orderState.reservations].sort((left, right) =>
      (Date.parse(right.createdAt) || 0) - (Date.parse(left.createdAt) || 0)
    );
    emptyMessage.hidden = reservations.length > 0;

    reservations.forEach((reservation) => {
      const card = document.createElement("article");
      card.className = "reservation-history-card";
      const header = document.createElement("div");
      header.className = "reservation-history-header";
      const heading = document.createElement("div");
      const reference = document.createElement("h2");
      reference.textContent = `Reservation ${reservation.reference}`;
      const createdAt = new Date(reservation.createdAt);
      const date = document.createElement("p");
      date.textContent = Number.isNaN(createdAt.getTime())
        ? "Date unavailable"
        : `Placed ${createdAt.toLocaleString(undefined, {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit"
        })}`;
      heading.append(reference, date);
      const total = document.createElement("strong");
      total.className = "reservation-history-total";
      total.textContent = `RM ${Number(reservation.total).toFixed(2)}`;
      header.append(heading, total);
      card.append(header);

      const paymentMethod = document.createElement("p");
      paymentMethod.className = "reservation-history-payment";
      paymentMethod.textContent = `Payment method: ${reservation.paymentMethodLabel || "Not specified"}`;

      reservation.growerOrders.forEach((growerOrder) => {
        const growerSection = document.createElement("section");
        growerSection.className = "reservation-grower-order";
        const growerHeader = document.createElement("div");
        growerHeader.className = "reservation-grower-header";
        const grower = document.createElement("h3");
        grower.textContent = growerOrder.grower;
        const status = isValidReservationStatus(growerOrder.status)
          ? growerOrder.status
          : "pending";
        const statusBadge = document.createElement("span");
        statusBadge.className = `reservation-status reservation-status-${status}`;
        statusBadge.textContent = reservationStatusLabels[status];
        growerHeader.append(grower, statusBadge);
        growerSection.append(growerHeader);

        const items = document.createElement("ul");
        items.className = "reservation-history-items";
        growerOrder.items.forEach((item) => {
          const line = document.createElement("li");
          const itemDetails = document.createElement("span");
          itemDetails.textContent =
            `${item.name} × ${item.quantity} · ${item.location} · Pickup: ${item.pickup}`;
          const lineTotal = document.createElement("strong");
          lineTotal.textContent =
            `RM ${(Number(item.price) * Number(item.quantity)).toFixed(2)}`;
          line.append(itemDetails, lineTotal);
          items.append(line);
        });
        growerSection.append(items);
        card.append(growerSection);
      });

      card.append(paymentMethod);
      reservationList.append(card);
    });
  }
}

const checkoutWorkspace = document.querySelector("[data-checkout-workspace]");
if (checkoutWorkspace) {
  const checkoutItems = checkoutWorkspace.querySelector("[data-checkout-items]");
  const checkoutEmpty = document.querySelector("[data-checkout-empty]");
  const checkoutForm = checkoutWorkspace.querySelector("[data-checkout-form]");
  const checkoutMessage = checkoutWorkspace.querySelector("[data-checkout-message]");
  const checkoutSubmit = checkoutWorkspace.querySelector("[data-checkout-submit]");
  const paymentMethodLabels = {
    "cash-on-pickup": "Cash on Pickup",
    "online-banking": "Online Banking",
    "e-wallet": "E-Wallet"
  };

  function showCheckoutMessage(text, isError) {
    checkoutMessage.textContent = text;
    checkoutMessage.classList.toggle("error", Boolean(isError));
  }

  function renderCheckout() {
    if (orderStateError) {
      showCheckoutMessage(`Could not load reservation cart: ${orderStateError}`, true);
    }
    if (orderState.cart.length === 0) {
      checkoutWorkspace.hidden = true;
      checkoutEmpty.hidden = false;
      return;
    }
    checkoutWorkspace.hidden = false;
    checkoutEmpty.hidden = true;
    checkoutItems.replaceChildren();
    let itemCount = 0;
    let total = 0;
    let hasUnavailableItems = false;

    orderState.cart.forEach((cartItem) => {
      const quantity = Number(cartItem.quantity);
      itemCount += quantity;
      let product;
      try {
        product = getReservableProduct(cartItem.id);
      } catch (error) {
        console.error("Could not load a checkout product.", error);
      }
      const row = document.createElement("article");
      row.className = "checkout-item";
      const image = document.createElement("div");
      image.className = "checkout-item-image";
      if (product?.image) {
        const productImage = document.createElement("img");
        productImage.src = product.image;
        productImage.alt = product.name;
        image.append(productImage);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "grower-image-placeholder";
        placeholder.setAttribute("aria-hidden", "true");
        placeholder.textContent = "🌱";
        image.append(placeholder);
      }
      const details = document.createElement("div");
      details.className = "checkout-item-info";
      const name = document.createElement("strong");
      name.textContent = product?.name || "Product unavailable";
      const grower = document.createElement("span");
      grower.textContent = product?.grower || "This listing may have been removed.";
      const pickup = document.createElement("span");
      pickup.textContent = product ? `${product.location} · Pickup: ${product.pickup}` : "Remove this item from your order summary.";
      details.append(name, grower, pickup);
      const amount = document.createElement("strong");
      amount.className = "checkout-item-total";
      if (product) {
        amount.textContent = `${quantity} × RM ${product.price.toFixed(2)} = RM ${(quantity * product.price).toFixed(2)}`;
        total += quantity * product.price;
        if (product.stock <= 0 || quantity > product.stock) {
          hasUnavailableItems = true;
          const warning = document.createElement("span");
          warning.className = "order-stock-warning";
          warning.textContent = product.stock <= 0
            ? "Out of stock"
            : `Only ${product.stock} ${product.stockUnit} available`;
          details.append(warning);
        }
      } else {
        hasUnavailableItems = true;
        amount.textContent = "Unavailable";
      }
      row.append(image, details, amount);
      checkoutItems.append(row);
    });

    checkoutWorkspace.querySelector("[data-checkout-item-count]").textContent = String(itemCount);
    checkoutWorkspace.querySelector("[data-checkout-total]").textContent = `RM ${total.toFixed(2)}`;
    checkoutSubmit.disabled =
      orderStateError !== "" || orderState.cart.length === 0 || hasUnavailableItems;
  }

  checkoutForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!checkoutForm.reportValidity()) return;
    const formData = new FormData(checkoutForm);
    const paymentMethod = String(formData.get("paymentMethod") || "");
    const paymentMethodLabel = paymentMethodLabels[paymentMethod];
    if (!paymentMethodLabel) {
      showCheckoutMessage("Choose a payment method to continue.", true);
      return;
    }
    if (orderStateError || orderState.cart.length === 0) {
      showCheckoutMessage("Your reservation cart is empty or unavailable.", true);
      return;
    }

    const reservedItems = [];
    let total = 0;
    for (const cartItem of orderState.cart) {
      let product;
      try {
        product = getReservableProduct(cartItem.id);
      } catch (error) {
        console.error("Could not verify a checkout product.", error);
      }
      const quantity = Number(cartItem.quantity);
      if (!product || product.stock <= 0 || quantity > product.stock) {
        showCheckoutMessage("One or more products are no longer available in the requested quantity.", true);
        renderCheckout();
        return;
      }
      reservedItems.push({ ...product, quantity });
      total += product.price * quantity;
    }
    const reservation = {
      reference: `TG-${Date.now().toString(36).toUpperCase()}`,
      createdAt: new Date().toISOString(),
      paymentMethod,
      paymentMethodLabel,
      items: reservedItems,
      growerOrders: groupReservationItems(reservedItems),
      total
    };
    const reservations = [...orderState.reservations, reservation];
    if (!saveOrderState({ ...orderState, cart: [], lastReservation: reservation, reservations })) {
      showCheckoutMessage("Could not save your reservation. Check browser storage and try again.", true);
      return;
    }
    window.location.href = "order.html";
  });

  renderCheckout();
}

const growerDashboard = document.querySelector("[data-grower-dashboard]");
if (growerDashboard) {
    const storageKey = publishedProductsKey;
    const form = growerDashboard.querySelector("[data-grower-form]");
    const rows = growerDashboard.querySelector("[data-listing-rows]");
    const message = growerDashboard.querySelector("[data-dashboard-message]");
    const formHeading = growerDashboard.querySelector("[data-form-heading]");
    const submitLabel = growerDashboard.querySelector("[data-submit-label]");
    const cancelEditButton = growerDashboard.querySelector("[data-cancel-edit]");
    const reservationsContainer = growerDashboard.querySelector("[data-grower-reservations]");
    const emptyReservations = growerDashboard.querySelector("[data-empty-reservations]");
    function showDashboardMessage(text, isError) {
      message.textContent = text;
      message.classList.toggle("error", Boolean(isError));
    }

    let listings;
    try {
      const savedListings = localStorage.getItem(storageKey);
      if (savedListings === null) {
        const oldDashboardListings = localStorage.getItem("tanigo-grower-dashboard-demo");
        listings = oldDashboardListings === null
          ? []
          : JSON.parse(oldDashboardListings)
            .filter((listing) => !String(listing.id).startsWith("demo-"))
            .map((listing) => ({
              ...listing,
              grower: listing.grower || "Ranau Organic Farm"
            }));
        localStorage.setItem(storageKey, JSON.stringify(listings));
      } else {
        listings = JSON.parse(savedListings);
      }
      if (!Array.isArray(listings)) {
        throw new Error("Published product data is not in the expected format.");
      }
    } catch (error) {
      showDashboardMessage(`Could not load published listings: ${error.message}`, true);
      form.querySelectorAll("input, select, textarea, button").forEach((control) => {
        control.disabled = true;
      });
    }

    function saveListings(nextListings) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(nextListings));
        listings = nextListings;
        return true;
      } catch (error) {
        showDashboardMessage(`Could not save dashboard listings: ${error.message}`, true);
        return false;
      }
    }

    function createCell(text) {
      const cell = document.createElement("td");
      cell.textContent = text;
      return cell;
    }

    function renderListings() {
      rows.replaceChildren();
      listings.forEach((product) => {
        const row = document.createElement("tr");
        const productCell = document.createElement("td");
        const productDetails = document.createElement("div");
        productDetails.className = "listing-product";
        if (product.image) {
          const image = document.createElement("img");
          image.src = product.image;
          image.alt = "";
          productDetails.append(image);
        } else {
          const placeholder = document.createElement("span");
          placeholder.className = "listing-placeholder";
          placeholder.setAttribute("aria-hidden", "true");
          placeholder.textContent = "✿";
          productDetails.append(placeholder);
        }

        const productText = document.createElement("div");
        const name = document.createElement("strong");
        name.textContent = product.name;
        const category = document.createElement("small");
        category.textContent = `${product.category} · ${product.location}`;
        productText.append(name, category);
        productDetails.append(productText);
        productCell.append(productDetails);
        row.append(productCell);
        row.append(createCell(`RM ${Number(product.price).toFixed(2)} / ${product.priceUnit}`));
        row.append(createCell(`${product.stock} ${product.stockUnit}`));
        row.append(createCell(product.pickup));

        const actionsCell = document.createElement("td");
        const actions = document.createElement("div");
        actions.className = "listing-actions";
        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.className = "listing-action";
        editButton.dataset.editId = product.id;
        editButton.textContent = "Edit";
        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "listing-action delete";
        deleteButton.dataset.deleteId = product.id;
        deleteButton.textContent = "Delete";
        actions.append(editButton, deleteButton);
        actionsCell.append(actions);
        row.append(actionsCell);
        rows.append(row);
      });

      growerDashboard.querySelector("[data-empty-listings]").hidden = listings.length > 0;
      growerDashboard.querySelector("[data-stat-listings]").textContent = String(listings.length);
      growerDashboard.querySelector("[data-stat-stock]").textContent =
        String(listings.reduce((total, product) => total + Number(product.stock), 0));
      growerDashboard.querySelector("[data-stat-low-stock]").textContent =
        String(listings.filter((product) => Number(product.stock) <= 5).length);
    }

    function renderReservations() {
      reservationsContainer.replaceChildren();
      if (orderStateError) {
        emptyReservations.hidden = true;
        showDashboardMessage(`Could not load buyer reservations: ${orderStateError}`, true);
        return;
      }
      const growerReservations = orderState.reservations
        .flatMap((reservation) => reservation.growerOrders.map((growerOrder) => ({
          reservation,
          growerOrder
        })))
        .sort((left, right) =>
          new Date(right.reservation.createdAt).getTime() -
          new Date(left.reservation.createdAt).getTime()
        );
      emptyReservations.hidden = growerReservations.length > 0;

      growerReservations.forEach(({ reservation, growerOrder }) => {
        const card = document.createElement("article");
        card.className = "grower-reservation-card";
        const header = document.createElement("div");
        header.className = "grower-reservation-header";
        const details = document.createElement("div");
        const grower = document.createElement("h3");
        grower.textContent = growerOrder.grower;
        const reference = document.createElement("p");
        reference.textContent = `Reservation ${reservation.reference}`;
        details.append(grower, reference);
        const statusLabel = document.createElement("label");
        statusLabel.className = "grower-reservation-status";
        statusLabel.textContent = "Status";
        const statusSelect = document.createElement("select");
        statusSelect.setAttribute(
          "aria-label",
          `Status for ${growerOrder.grower}, reservation ${reservation.reference}`
        );
        Object.entries(reservationStatusLabels).forEach(([value, label]) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label;
          option.selected = growerOrder.status === value;
          statusSelect.append(option);
        });
        statusLabel.append(statusSelect);
        header.append(details, statusLabel);
        card.append(header);

        const items = document.createElement("ul");
        items.className = "grower-reservation-items";
        let growerTotal = 0;
        growerOrder.items.forEach((item) => {
          const listItem = document.createElement("li");
          const quantity = Number(item.quantity);
          const price = Number(item.price);
          listItem.textContent =
            `${item.name} × ${quantity} — RM ${(price * quantity).toFixed(2)}`;
          growerTotal += price * quantity;
          items.append(listItem);
        });
        card.append(items);
        const total = document.createElement("p");
        total.className = "grower-reservation-total";
        total.textContent = `Grower subtotal: RM ${growerTotal.toFixed(2)}`;
        card.append(total);

        statusSelect.addEventListener("change", () => {
          const result = updateGrowerReservationStatus(
            reservation.reference,
            growerOrder.grower,
            statusSelect.value
          );
          if (!result.ok) {
            showDashboardMessage(result.message, true);
            renderReservations();
            return;
          }
          showDashboardMessage(
            `${growerOrder.grower} reservation ${reservation.reference} updated to ${reservationStatusLabels[statusSelect.value]}.`,
            false
          );
          renderReservations();
        });
        reservationsContainer.append(card);
      });
    }

    function resetProductForm() {
      form.reset();
      form.elements.id.value = "";
      formHeading.textContent = "Publish a product";
      submitLabel.textContent = "Publish listing";
      cancelEditButton.hidden = true;
    }

    function editListing(productId) {
      const product = listings.find((listing) => listing.id === productId);
      if (!product) {
        showDashboardMessage("That listing could not be found.", true);
        return;
      }
      Object.entries(product).forEach(([name, value]) => {
        if (name === "image") {
          form.elements.image.value = String(value).startsWith("data:image/") ? "" : String(value);
        } else if (form.elements[name]) {
          form.elements[name].value = String(value);
        }
      });
      form.elements.imageUpload.value = "";
      formHeading.textContent = "Edit published listing";
      submitLabel.textContent = "Save changes";
      cancelEditButton.hidden = false;
      form.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function encodeUploadedImage(file) {
      return new Promise((resolve, reject) => {
        const supportedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
        if (!supportedTypes.includes(file.type.toLowerCase())) {
          reject(new Error("Choose a JPEG, PNG, WebP, or GIF image."));
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          reject(new Error("Image files must be 5 MB or smaller."));
          return;
        }

        const reader = new FileReader();
        reader.onerror = () => reject(reader.error || new Error("The image file could not be read."));
        reader.onload = () => {
          if (typeof reader.result !== "string") {
            reject(new Error("The image file could not be read."));
            return;
          }
          const source = new Image();
          source.onerror = () => reject(new Error("The selected file is not a supported image."));
          source.onload = () => {
            if (!source.naturalWidth || !source.naturalHeight ||
                source.naturalWidth * source.naturalHeight > 40000000) {
              reject(new Error("The image dimensions are too large to upload."));
              return;
            }
            const maxDimension = 1200;
            const scale = Math.min(1, maxDimension / Math.max(source.naturalWidth, source.naturalHeight));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
            const context = canvas.getContext("2d");
            if (!context) {
              reject(new Error("The image could not be processed."));
              return;
            }
            context.fillStyle = "#fff";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(source, 0, 0, canvas.width, canvas.height);
            try {
              resolve(canvas.toDataURL("image/jpeg", 0.82));
            } catch (error) {
              reject(error);
            }
          };
          source.src = reader.result;
        };
        reader.readAsDataURL(file);
      });
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const formData = new FormData(form);
      const id = String(formData.get("id") || `grower-${Date.now().toString(36)}`);
      const uploadedImage = form.elements.imageUpload.files[0];
      let image = String(formData.get("image") || "").trim();
      if (uploadedImage) {
        try {
          image = await encodeUploadedImage(uploadedImage);
        } catch (error) {
          showDashboardMessage(error.message || "The selected image could not be uploaded.", true);
          return;
        }
      } else if (!image) {
        image = listings.find((listing) => listing.id === id)?.image || "";
      }
      if (image && !image.startsWith("data:image/")) {
        try {
          const imageUrl = new URL(image);
          if (imageUrl.protocol !== "https:" && imageUrl.protocol !== "http:") {
            throw new Error("Image URL must use HTTP or HTTPS.");
          }
        } catch (error) {
          showDashboardMessage(error.message || "Enter a valid image URL.", true);
          return;
        }
      }

      const product = {
        id,
        grower: String(formData.get("grower")).trim(),
        name: String(formData.get("name")).trim(),
        category: String(formData.get("category")),
        price: Number(formData.get("price")),
        priceUnit: String(formData.get("priceUnit")).trim(),
        stock: Number(formData.get("stock")),
        stockUnit: String(formData.get("stockUnit")).trim(),
        location: String(formData.get("location")).trim(),
        pickup: String(formData.get("pickup")).trim(),
        image,
        description: String(formData.get("description") || "").trim()
      };
      const isEditing = listings.some((listing) => listing.id === id);
      const nextListings = isEditing
        ? listings.map((listing) => listing.id === id ? product : listing)
        : [...listings, product];
      if (saveListings(nextListings)) {
        renderListings();
        resetProductForm();
        showDashboardMessage(isEditing ? "Published listing updated." : "Product published to Browse Produce.", false);
      }
    });

    rows.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.dataset.editId) {
        editListing(button.dataset.editId);
      } else if (button.dataset.deleteId) {
        const product = listings.find((listing) => listing.id === button.dataset.deleteId);
        if (product && window.confirm(`Delete "${product.name}" from this dashboard?`)) {
          const nextListings = listings.filter((listing) => listing.id !== product.id);
          if (saveListings(nextListings)) {
            renderListings();
            showDashboardMessage("Published listing deleted.", false);
          }
        }
      }
    });

    growerDashboard.querySelector("[data-new-product]").addEventListener("click", () => {
      resetProductForm();
      form.querySelector('[name="name"]').focus();
    });
    cancelEditButton.addEventListener("click", resetProductForm);

    if (Array.isArray(listings)) renderListings();
    renderReservations();
}
